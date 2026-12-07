import { Hono } from "hono";
import { randomToken, sha256 } from "../lib/crypto";
import { getSession } from "../lib/session";
import { errorMessage, findTenantId, validSlug } from "../lib/webauthn-db";
import { MAX_TEXT_LENGTH, SUPPORTED_SCOPES, issuerFor, singleParam } from "./shared";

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
  const nonce = singleParam(params, "nonce");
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
    const client = await c.env.DB
      .prepare("SELECT redirect_uri FROM oidc_clients WHERE tenant_id = ? AND client_id = ?")
      .bind(tenantId, clientId)
      .first<{ redirect_uri: string }>();
    if (!client || client.redirect_uri !== redirectUri) {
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
    if (typeof scope !== "string" || !scope.split(" ").includes("openid")) {
      return fail("invalid_scope", "scope must include openid");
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
    if (nonce === null || (typeof nonce === "string" && nonce.length > MAX_TEXT_LENGTH)) {
      return fail("invalid_request", "nonce is invalid");
    }

    const session = await getSession(c, tenantId);
    if (!session) {
      return c.redirect(
        `/t/${slug}/login?return=${encodeURIComponent(url.pathname + url.search)}`,
        302,
      );
    }

    // Unknown scopes are dropped. The response scope is the granted set, not the request.
    const grantedScope = [...new Set(scope.split(" ").filter((s) => SUPPORTED_SCOPES.includes(s)))].join(" ");

    const code = randomToken();
    const codeHash = await sha256(code);
    const now = Date.now();
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM auth_codes WHERE expires_at <= ?").bind(now),
      c.env.DB.prepare(
        "UPDATE sessions SET last_client_id = ? WHERE id_hash = ? AND tenant_id = ? AND user_id = ?",
      ).bind(clientId, session.idHash, tenantId, session.userId),
      c.env.DB
        .prepare(
          "INSERT INTO auth_codes (code_hash, tenant_id, client_id, user_id, redirect_uri, " +
            "code_challenge, scope, nonce, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          codeHash,
          tenantId,
          clientId,
          session.userId,
          redirectUri,
          codeChallenge,
          grantedScope,
          nonce ?? null,
          now + CODE_TTL_MS,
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
