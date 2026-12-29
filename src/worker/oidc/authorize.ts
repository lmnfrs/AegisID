import { Hono } from "hono";
import { randomToken, sha256 } from "../lib/crypto";
import { requestDetails } from "../lib/request-details";
import { getSession } from "../lib/session";
import { errorMessage, findTenantId, validSlug } from "../lib/webauthn-db";
import { MAX_TEXT_LENGTH, findOidcClient, issuerFor, parseScopeNames, singleParam } from "./shared";

export const authorize = new Hono<{ Bindings: Env }>();

const CODE_TTL_MS = 60_000;
const CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const INVALID_CLIENT_MESSAGE = "Invalid client or redirect_uri";

function redirectWith(base: string, params: Record<string, string | undefined>): string {
  const target = new URL(base);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) target.searchParams.set(name, value);
  }
  return target.toString();
}

authorize.get("/authorize", async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ error: "Invalid tenant slug" }, 400);

  const url = new URL(c.req.url);
  const params = url.searchParams;
  const clientId = singleParam(params, "client_id");
  const redirectUri = singleParam(params, "redirect_uri");
  const responseType = singleParam(params, "response_type");
  const scope = singleParam(params, "scope");
  const state = singleParam(params, "state");
  const codeChallenge = singleParam(params, "code_challenge");
  const codeChallengeMethod = singleParam(params, "code_challenge_method");
  const issuer = issuerFor(c, slug);

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json({ error: "Unknown tenant" }, 404);

    // The client is checked before anything else. Until it passes, never redirect.
    if (typeof clientId !== "string" || typeof redirectUri !== "string") {
      return c.text(INVALID_CLIENT_MESSAGE, 400);
    }
    const client = await findOidcClient(c.env.DB, tenantId, clientId);
    if (!client || client.redirectUri !== redirectUri) {
      return c.text(INVALID_CLIENT_MESSAGE, 400);
    }

    // Only echo state back when it is a valid single value of the allowed length.
    const safeState = typeof state === "string" && state.length <= MAX_TEXT_LENGTH ? state : undefined;
    const fail = (error: string, description: string) =>
      c.redirect(
        redirectWith(redirectUri, {
          error,
          error_description: description,
          state: safeState,
          iss: issuer,
        }),
        302,
      );

    if (responseType !== "code") {
      return fail("unsupported_response_type", "response_type must be code");
    }
    const requestedScopes = parseScopeNames(scope);
    if (requestedScopes === null) {
      return fail("invalid_scope", "scope must be a list of space-separated names");
    }
    if (!requestedScopes.includes("openid")) {
      return fail("invalid_scope", "scope must include openid");
    }
    if (requestedScopes.some((name) => !client.scopes.includes(name))) {
      return fail("invalid_scope", "scope is not allowed for this client");
    }
    if (codeChallengeMethod !== "S256") {
      return fail("invalid_request", "code_challenge_method must be S256");
    }
    if (typeof codeChallenge !== "string" || !CODE_CHALLENGE_PATTERN.test(codeChallenge)) {
      return fail("invalid_request", "code_challenge is invalid");
    }
    if (state === null || (typeof state === "string" && state.length > MAX_TEXT_LENGTH)) {
      return fail("invalid_request", "state is invalid");
    }

    const session = await getSession(c, tenantId);
    if (!session) {
      return c.redirect(
        `/t/${slug}/login?return=${encodeURIComponent(url.pathname + url.search)}`,
        302,
      );
    }

    const grantedScope = requestedScopes.join(" ");

    const code = randomToken();
    const codeHash = await sha256(code);
    const now = Date.now();
    const { ip, userAgent } = requestDetails(c);
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM auth_codes WHERE expires_at <= ?").bind(now),
      c.env.DB.prepare(
        "UPDATE sessions SET last_client_id = ? WHERE id_hash = ? AND tenant_id = ? AND user_id = ?",
      ).bind(clientId, session.idHash, tenantId, session.userId),
      c.env.DB.prepare(
        "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, " +
          "created_at, service_id, service_name, sign_in_id, ip_address, user_agent) " +
          "SELECT ?, s.tenant_id, s.user_id, ?, s.user_id, 'oidc_authorized', ?, client.client_uuid, client.name, s.sign_in_event_id, ?, ? " +
          "FROM sessions s JOIN oidc_clients client ON client.tenant_id = s.tenant_id AND client.client_uuid = ? " +
          "WHERE s.id_hash = ? AND s.tenant_id = ? AND s.user_id = ? AND client.status = 'active' AND client.redirect_uri = ?",
      ).bind(
        crypto.randomUUID(), session.username, now, ip, userAgent, client.clientUuid, session.idHash, tenantId,
        session.userId, redirectUri,
      ),
      // No code is stored if the app was disabled or its redirect URI changed since it was read.
      c.env.DB
        .prepare(
          "INSERT INTO auth_codes (code_hash, tenant_id, client_id, user_id, redirect_uri, " +
            "code_challenge, scope, expires_at) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM oidc_clients " +
            "WHERE tenant_id = ? AND client_id = ? AND status = 'active' AND redirect_uri = ?)",
        )
        .bind(
          codeHash,
          tenantId,
          clientId,
          session.userId,
          redirectUri,
          codeChallenge,
          grantedScope,
          now + CODE_TTL_MS,
          tenantId,
          clientId,
          redirectUri,
        ),
    ]);

    c.header("Cache-Control", "no-store");
    return c.redirect(
      redirectWith(redirectUri, { code, state: safeState, iss: issuer }),
      302,
    );
  } catch (e) {
    console.error(JSON.stringify({ msg: "authorize failed", error: errorMessage(e) }));
    return c.text("Server error", 500);
  }
});
