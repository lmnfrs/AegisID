import { Hono } from "hono";
import type { Context } from "hono";
import { base64UrlEncode, sha256, timingSafeEqual } from "../lib/crypto";
import { ACCESS_TOKEN_TTL_SECONDS, OIDC_ACCESS_AUDIENCE, signAccessToken } from "../lib/jwt";
import { authRateLimit } from "../lib/ratelimit";
import { errorMessage, findTenantId, validSlug } from "../lib/webauthn-db";
import { OPENID_SCOPE_BIT, PROFILE_SCOPE_ID, findOidcClient, issuerFor, readStoredOidcScopeMask, scopeBitForId } from "./shared";

export const token = new Hono<{ Bindings: Env }>();

const MAX_CODE_LENGTH = 256;
const CODE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;

function formString(form: Record<string, unknown>, name: string): string | undefined {
  const value = form[name];
  return typeof value === "string" ? value : undefined;
}

function tokenError(c: Context<{ Bindings: Env }>, error: string): Response {
  return c.json({ error }, 400);
}

token.post("/token", authRateLimit, async (c) => {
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
          "RETURNING tenant_id, client_id, user_id, redirect_uri, code_challenge, scope, expires_at",
      )
      .bind(codeHash)
      .first<{
        tenant_id: string;
        client_id: string;
        user_id: string;
        redirect_uri: string;
        code_challenge: string;
        scope: string;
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

    const client = await findOidcClient(c.env.DB, tenantId, clientId);
    if (!client) return tokenError(c, "invalid_grant");
    const scopeMask = readStoredOidcScopeMask(row.scope, client.scopeSlots);
    if (
      scopeMask === null || (scopeMask & OPENID_SCOPE_BIT) === 0n ||
      (scopeMask & client.scopeMask) !== scopeMask
    ) {
      return tokenError(c, "invalid_grant");
    }

    const user = await c.env.DB
      .prepare("SELECT username FROM users WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, row.user_id)
      .first<{ username: string }>();
    if (!user) return tokenError(c, "invalid_grant");

    const issuer = issuerFor(c, slug);
    const username = (scopeMask & scopeBitForId(client.scopeSlots, PROFILE_SCOPE_ID)) !== 0n ? user.username : undefined;
    const canonicalScope = scopeMask.toString(16);
    const idToken = await signAccessToken(c.env, {
      issuer,
      audience: clientId,
      userId: row.user_id,
      username,
    });
    const accessToken = await signAccessToken(c.env, {
      issuer,
      audience: OIDC_ACCESS_AUDIENCE,
      userId: row.user_id,
      username,
      scope: canonicalScope,
      clientId,
      clientUuid: client.clientUuid,
    });

    return c.json({
      access_token: accessToken.token,
      token_type: "Bearer",
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      id_token: idToken.token,
      scope: canonicalScope,
    });
  } catch (e) {
    console.error(JSON.stringify({ msg: "token failed", error: errorMessage(e) }));
    return c.json({ error: "server_error" }, 500);
  }
});
