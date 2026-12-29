import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { randomToken, sha256 } from "./crypto";
import { requestDetails } from "./request-details";
import { findTenantId, validSlug } from "./webauthn-db";

// Server-side browser sessions. The raw token lives only in the cookie; the
// `sessions` table stores SHA-256(token) as id_hash (see migrations/0003_oidc.sql).
//
// Tenants are isolated: each session cookie is scoped to Path=/t/<slug>, so the browser keeps one
// session per tenant side by side and sends only that tenant's cookie to that tenant's routes.
// The server never chooses between tenants' sessions; it still checks the row's tenant_id.

export const SESSION_TTL_SECONDS = 8 * 60 * 60;
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;

function isHttps(requestUrl: string): boolean {
  return new URL(requestUrl).protocol === "https:";
}

// __Secure- requires only the Secure flag, so it is used over https. (__Host- would force
// Path=/ and defeat the per-tenant scoping.) Plain http local dev uses the unprefixed name
// because browsers do not store Secure cookies over http.
export function sessionCookieName(requestUrl: string): string {
  return isHttps(requestUrl) ? "__Secure-aegis_session" : "aegis_session";
}

// `slug` must come from a validated source: a tenant route's :slug after validSlug, or the tenants
// table (tenant-neutral sign-in), whose slugs are validated when the tenant is created.
function cookiePath(slug: string): string {
  return `/t/${slug}`;
}

// Sessions before per-tenant scoping used Path=/ (and __Host- on https). Clear them so a stale
// origin-wide cookie cannot shadow the scoped one.
function clearLegacyCookies(c: Context<{ Bindings: Env }>): void {
  const secure = isHttps(c.req.url);
  deleteCookie(c, secure ? "__Host-aegis_session" : "aegis_session", { path: "/", secure });
}

export async function createSession(
  c: Context<{ Bindings: Env }>,
  tenantId: string,
  slug: string,
  userId: string,
  credentialId: string,
  attachment: "platform" | "cross-platform" | null,
): Promise<boolean> {
  const token = randomToken();
  const idHash = await sha256(token);
  const now = Date.now();
  const signInId = crypto.randomUUID();
  const countryValue = c.req.raw.cf?.country;
  const country = typeof countryValue === "string" && /^[A-Z]{2}$/.test(countryValue)
    ? countryValue : null;
  const { ip, userAgent } = requestDetails(c);
  // The sign-in event and the session both require an active user, so a sign-in that races with a
  // suspension records nothing and creates no session.
  const [, , inserted] = await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    c.env.DB.prepare(
      "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, " +
        "created_at, country, passkey_name, authenticator_attachment, ip_address, user_agent) " +
        "SELECT ?, u.tenant_id, u.id, u.username, u.id, 'sign_in', ?, ?, c.nickname, ?, ?, ? " +
        "FROM users u LEFT JOIN credentials c ON c.tenant_id = u.tenant_id AND c.user_id = u.id AND c.id = ? " +
        "WHERE u.tenant_id = ? AND u.id = ? AND u.status = 'active'",
    ).bind(signInId, now, country, attachment, ip, userAgent, credentialId, tenantId, userId),
    c.env.DB
      .prepare(
        "INSERT INTO sessions (id_hash, tenant_id, user_id, created_at, expires_at, " +
          "credential_id, country, authenticator_attachment, sign_in_event_id) " +
          "SELECT ?, u.tenant_id, u.id, ?, ?, ?, ?, ?, ? FROM users u " +
          "WHERE u.tenant_id = ? AND u.id = ? AND u.status = 'active'",
      )
      .bind(
        idHash, now, now + SESSION_TTL_MS, credentialId, country, attachment, signInId,
        tenantId, userId,
      ),
  ]);
  if (inserted.meta.changes !== 1) return false;

  setCookie(c, sessionCookieName(c.req.url), token, {
    httpOnly: true,
    secure: isHttps(c.req.url),
    sameSite: "Lax",
    path: cookiePath(slug),
    maxAge: SESSION_TTL_SECONDS,
  });
  clearLegacyCookies(c);
  return true;
}

export type Role = "user" | "admin";

export async function getSession(
  c: Context<{ Bindings: Env }>,
  tenantId: string,
): Promise<{ userId: string; username: string; role: Role; idHash: Uint8Array<ArrayBuffer> } | null> {
  const token = getCookie(c, sessionCookieName(c.req.url));
  if (!token) return null;
  const idHash = await sha256(token);
  const row = await c.env.DB
    .prepare(
      "SELECT s.user_id, u.username, u.role FROM sessions s " +
        "JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id " +
        "WHERE s.id_hash = ? AND s.tenant_id = ? AND s.expires_at > ? AND u.status = 'active'",
    )
    .bind(idHash, tenantId, Date.now())
    .first<{ user_id: string; username: string; role: string }>();
  if (!row) return null;
  const role: Role = row.role === "admin" ? "admin" : "user";
  return { userId: row.user_id, username: row.username, role, idHash };
}

export async function destroySession(
  c: Context<{ Bindings: Env }>,
  tenantId: string,
): Promise<void> {
  const name = sessionCookieName(c.req.url);
  const token = getCookie(c, name);
  if (token) {
    const idHash = await sha256(token);
    await c.env.DB
      .prepare("DELETE FROM sessions WHERE id_hash = ? AND tenant_id = ?")
      .bind(idHash, tenantId)
      .run();
  }
  deleteCookie(c, name, { path: cookiePath(c.req.param("slug") ?? ""), secure: isHttps(c.req.url) });
  clearLegacyCookies(c);
}

export type SessionInfo = {
  tenantId: string;
  userId: string;
  username: string;
  role: Role;
  idHash: Uint8Array<ArrayBuffer>;
};

declare module "hono" {
  interface ContextVariableMap {
    session: SessionInfo;
  }
}

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;

// Requires a valid cookie session for the tenant in :slug. Sets c.var.session.
// Non-GET requests must send Content-Type: application/json. A cross-site form cannot set that
// without a CORS preflight, which is the CSRF guard on top of SameSite=Lax.
// Path generic is `any` so the middleware fits any route literal; the slug is read at runtime.
// oxlint-disable-next-line typescript/no-explicit-any
export const requireSession: MiddlewareHandler<{ Bindings: Env }, any> = async (c, next) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400, NO_STORE);

  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    const type = (c.req.header("Content-Type") ?? "").toLowerCase();
    if (!type.startsWith("application/json")) {
      return c.json({ ok: false, error: "Content-Type must be application/json" }, 415, NO_STORE);
    }
  }

  const tenantId = await findTenantId(c.env.DB, slug);
  if (!tenantId) return c.json({ ok: false, error: "Unauthorized" }, 401, NO_STORE);
  const session = await getSession(c, tenantId);
  if (!session) return c.json({ ok: false, error: "Unauthorized" }, 401, NO_STORE);

  const { userId, username, role, idHash } = session;
  c.set("session", { tenantId, userId, username, role, idHash });
  await next();
};

// Requires an admin role. Must run after requireSession (it reads c.var.session).
// oxlint-disable-next-line typescript/no-explicit-any
export const requireAdmin: MiddlewareHandler<{ Bindings: Env }, any> = async (c, next) => {
  if (c.get("session").role !== "admin") {
    return c.json({ ok: false, error: "Forbidden" }, 403, NO_STORE);
  }
  await next();
};
