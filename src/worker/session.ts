import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { randomToken, sha256 } from "./crypto";

// Server-side browser sessions. The raw token lives only in the cookie; the
// `sessions` table stores SHA-256(token) as id_hash (see migrations/0003_oidc.sql).

export const SESSION_TTL_SECONDS = 8 * 60 * 60;
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;

function isHttps(requestUrl: string): boolean {
  return new URL(requestUrl).protocol === "https:";
}

// __Host- prefix requires Secure, so it is used only over https. Plain http local dev uses
// the unprefixed name because browsers do not store Secure cookies over http.
export function sessionCookieName(requestUrl: string): string {
  return isHttps(requestUrl) ? "__Host-aegis_session" : "aegis_session";
}

export async function createSession(
  c: Context<{ Bindings: Env }>,
  tenantId: string,
  userId: string,
): Promise<void> {
  const token = randomToken();
  const idHash = await sha256(token);
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    c.env.DB
      .prepare(
        "INSERT INTO sessions (id_hash, tenant_id, user_id, created_at, expires_at) " +
          "VALUES (?, ?, ?, ?, ?)",
      )
      .bind(idHash, tenantId, userId, now, now + SESSION_TTL_MS),
  ]);

  setCookie(c, sessionCookieName(c.req.url), token, {
    httpOnly: true,
    secure: isHttps(c.req.url),
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function getSession(
  c: Context<{ Bindings: Env }>,
  tenantId: string,
): Promise<{ userId: string; username: string } | null> {
  const token = getCookie(c, sessionCookieName(c.req.url));
  if (!token) return null;
  const idHash = await sha256(token);
  const row = await c.env.DB
    .prepare(
      "SELECT s.user_id, u.username FROM sessions s " +
        "JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.user_id " +
        "WHERE s.id_hash = ? AND s.tenant_id = ? AND s.expires_at > ?",
    )
    .bind(idHash, tenantId, Date.now())
    .first<{ user_id: string; username: string }>();
  if (!row) return null;
  return { userId: row.user_id, username: row.username };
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
  deleteCookie(c, name, { path: "/", secure: isHttps(c.req.url) });
}
