import { Hono } from "hono";
import type { Context } from "hono";
import { base64UrlEncode, randomToken, sha256, timingSafeEqual } from "./crypto";
import { expectedOrigin } from "./origin";
import { ACCESS_TOKEN_TTL_SECONDS, OIDC_ACCESS_AUDIENCE, signAccessToken } from "./jwt";
import { authRateLimit } from "./ratelimit";
import { getSession } from "./session";
import { errorMessage, findTenantId, validSlug } from "./webauthn-db";

// Authorization code endpoints. Mounted under /t/:slug/api/v1/oidc by src/worker/index.ts.
export const oidc = new Hono<{ Bindings: Env }>();

const CODE_TTL_MS = 60_000;
const MAX_CODE_LENGTH = 256;
const MAX_TEXT_LENGTH = 512;
const CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const CODE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;
const INVALID_CLIENT_MESSAGE = "Invalid client or redirect_uri";

// undefined = absent, null = repeated (invalid), string = the single value.
function singleParam(params: URLSearchParams, name: string): string | null | undefined {
  const values = params.getAll(name);
  if (values.length > 1) return null;
  return values[0];
}

function formString(form: Record<string, unknown>, name: string): string | undefined {
  const value = form[name];
  return typeof value === "string" ? value : undefined;
}

function redirectWith(base: string, params: Record<string, string | undefined>): string {
  const target = new URL(base);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) target.searchParams.set(name, value);
  }
  return target.toString();
}

function issuerFor(c: Context<{ Bindings: Env }>, slug: string): string {
  return `${expectedOrigin(c.env.RP_ORIGIN, c.req.url)}/t/${slug}`;
}

function tokenError(c: Context<{ Bindings: Env }>, error: string): Response {
  return c.json({ error }, 400);
}

oidc.get("/authorize", async (c) => {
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

    const code = randomToken();
    const codeHash = await sha256(code);
    const now = Date.now();
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM auth_codes WHERE expires_at <= ?").bind(now),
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
          scope,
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

oidc.post("/token", authRateLimit, async (c) => {
  c.header("Cache-Control", "no-store");
  c.header("Pragma", "no-cache");

  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return tokenError(c, "invalid_request");

  const contentType = (c.req.header("content-type") ?? "").toLowerCase();
  if (!contentType.startsWith("application/x-www-form-urlencoded")) {
    return tokenError(c, "invalid_request");
  }

  const form: Record<string, unknown> | null = await c.req.parseBody({ all: true }).catch(() => null);
  if (!form) return tokenError(c, "invalid_request");

  const grantType = formString(form, "grant_type");
  const code = formString(form, "code");
  const redirectUri = formString(form, "redirect_uri");
  const clientId = formString(form, "client_id");
  const codeVerifier = formString(form, "code_verifier");
  if (
    grantType === undefined ||
    code === undefined ||
    redirectUri === undefined ||
    clientId === undefined ||
    codeVerifier === undefined
  ) {
    return tokenError(c, "invalid_request");
  }
  if (grantType !== "authorization_code") return tokenError(c, "unsupported_grant_type");
  if (!CODE_VERIFIER_PATTERN.test(codeVerifier)) return tokenError(c, "invalid_request");
  if (code.length > MAX_CODE_LENGTH) return tokenError(c, "invalid_request");

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return tokenError(c, "invalid_request");

    // Single use: the row is deleted even when the checks below reject the code.
    const codeHash = await sha256(code);
    const row = await c.env.DB
      .prepare(
        "DELETE FROM auth_codes WHERE code_hash = ? " +
          "RETURNING tenant_id, client_id, user_id, redirect_uri, code_challenge, scope, nonce, expires_at",
      )
      .bind(codeHash)
      .first<{
        tenant_id: string;
        client_id: string;
        user_id: string;
        redirect_uri: string;
        code_challenge: string;
        scope: string;
        nonce: string | null;
        expires_at: number;
      }>();
    if (!row) return tokenError(c, "invalid_grant");
    if (
      !(row.expires_at > Date.now()) ||
      row.tenant_id !== tenantId ||
      row.client_id !== clientId ||
      row.redirect_uri !== redirectUri
    ) {
      return tokenError(c, "invalid_grant");
    }

    const computed = base64UrlEncode(await sha256(codeVerifier));
    const matches = timingSafeEqual(
      new TextEncoder().encode(computed),
      new TextEncoder().encode(row.code_challenge),
    );
    if (!matches) return tokenError(c, "invalid_grant");

    const user = await c.env.DB
      .prepare("SELECT username FROM users WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, row.user_id)
      .first<{ username: string }>();
    if (!user) return tokenError(c, "invalid_grant");

    const issuer = issuerFor(c, slug);
    const idToken = await signAccessToken(c.env, {
      issuer,
      audience: clientId,
      userId: row.user_id,
      username: user.username,
      nonce: row.nonce ?? undefined,
    });
    const accessToken = await signAccessToken(c.env, {
      issuer,
      audience: OIDC_ACCESS_AUDIENCE,
      userId: row.user_id,
      username: user.username,
    });

    return c.json({
      access_token: accessToken.token,
      token_type: "Bearer",
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      id_token: idToken.token,
      scope: row.scope,
    });
  } catch (e) {
    console.error(JSON.stringify({ msg: "token failed", error: errorMessage(e) }));
    return c.json({ error: "server_error" }, 500);
  }
});
