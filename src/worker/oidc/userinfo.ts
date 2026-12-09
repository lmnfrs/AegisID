import { Hono } from "hono";
import type { Context } from "hono";
import { OIDC_ACCESS_AUDIENCE, verifyAccessToken } from "../lib/jwt";
import { errorMessage, findTenantId, validSlug } from "../lib/webauthn-db";
import { EMAIL_SCOPE_ID, OPENID_SCOPE_BIT, PROFILE_SCOPE_ID, findOidcClient, issuerFor, readStoredOidcScopeMask, scopeBitForId, scopeSlotsMask } from "./shared";

export const userinfo = new Hono<{ Bindings: Env }>();

const BEARER_PATTERN = /^Bearer ([A-Za-z0-9\-._~+/]+=*)$/i;
const MAX_TOKEN_LENGTH = 4096;

type UserinfoResponse = {
  sub: string;
  preferred_username?: string;
  email?: string;
  email_verified?: boolean;
};

function invalidToken(c: Context<{ Bindings: Env }>): Response {
  c.header("WWW-Authenticate", 'Bearer error="invalid_token"');
  return c.json({ error: "invalid_token" }, 401);
}

// Not rate limited: this is a token-guarded resource endpoint, and clients share IPs.
userinfo.on(["GET", "POST"], "/userinfo", async (c) => {
  c.header("Cache-Control", "no-store");
  c.header("Pragma", "no-cache");

  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ error: "invalid_request" }, 400);

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return invalidToken(c);

    const header = c.req.header("Authorization");
    if (header === undefined) {
      c.header("WWW-Authenticate", "Bearer");
      return c.json({ error: "invalid_request" }, 401);
    }
    const token = BEARER_PATTERN.exec(header)?.[1];
    if (token === undefined || token.length > MAX_TOKEN_LENGTH) return invalidToken(c);

    const verified = await verifyAccessToken(c.env, token, {
      issuer: issuerFor(c, slug),
      audience: OIDC_ACCESS_AUDIENCE,
    });
    if (!verified.ok) return invalidToken(c);
    const { claims } = verified;

    const client = claims.client_uuid !== undefined
      ? await findOidcClient(c.env.DB, tenantId, claims.client_uuid, "client_uuid")
      : claims.client_id !== undefined
        ? await findOidcClient(c.env.DB, tenantId, claims.client_id)
        : null;
    if (!client) return invalidToken(c);

    // Old tokens used catalog IDs as slots, even if a public client ID was reused.
    const scopeSlots = claims.client_uuid === undefined
      ? client.scopeSlots.filter(({ slot, scopeId }) => slot === scopeId)
      : client.scopeSlots;
    const enabledMask = claims.client_uuid === undefined ? scopeSlotsMask(scopeSlots) : client.scopeMask;
    const scopeMask = readStoredOidcScopeMask(claims.scope, scopeSlots);
    if (scopeMask === null || (scopeMask & OPENID_SCOPE_BIT) === 0n) {
      c.header("WWW-Authenticate", 'Bearer error="insufficient_scope", scope="1"');
      return c.json({ error: "insufficient_scope" }, 403);
    }
    if ((scopeMask & enabledMask) !== scopeMask) return invalidToken(c);

    const user = await c.env.DB
      .prepare("SELECT username, email, email_verified_at FROM users WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, claims.sub)
      .first<{ username: string; email: string | null; email_verified_at: number | null }>();
    if (!user) return invalidToken(c);

    const body: UserinfoResponse = { sub: claims.sub };
    if ((scopeMask & scopeBitForId(scopeSlots, PROFILE_SCOPE_ID)) !== 0n) body.preferred_username = user.username;
    if ((scopeMask & scopeBitForId(scopeSlots, EMAIL_SCOPE_ID)) !== 0n && user.email !== null) {
      body.email = user.email;
      body.email_verified = user.email_verified_at !== null;
    }
    return c.json(body);
  } catch (e) {
    console.error(JSON.stringify({ msg: "userinfo failed", error: errorMessage(e) }));
    return c.json({ error: "server_error" }, 500);
  }
});
