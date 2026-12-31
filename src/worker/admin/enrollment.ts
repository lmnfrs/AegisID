import { Hono } from "hono";
import { randomToken, sha256 } from "../lib/crypto";
import { expectedOrigin } from "../lib/origin";
import { authRateLimit } from "../lib/ratelimit";
import { requestDetails } from "../lib/request-details";
import { requireStepUp } from "../lib/stepup";
import { errorMessage, readBody } from "../lib/webauthn-db";
import { parseEmail, sendMail } from "../recover/shared";
import { BULK_MAX, parseUserIds } from "./accounts";

// Admin user creation and enrollment invitations (ADR 0010). Mounted on the admin router, which
// applies requireSession and requireAdmin. Every route here also needs step-up: a stolen admin
// cookie must not be able to create another account and outlive its session.
export const enrollment = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
const INVITATION_TTL_MS = 24 * 60 * 60 * 1000;
const USERNAME_MAX = 64;
const FULL_NAME_MAX = 120;
const MAIL_CONCURRENCY = 5;

type Inviter = { tenantId: string; adminId: string; adminName: string; ip: string | null; userAgent: string | null };

function parseText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length >= 1 && text.length <= max && !/\p{Cc}/u.test(text) ? text : null;
}

// The two statements that invite one user, in this order. The first returns the address only if the
// user can be invited. The second records user_invited only if the first stored the row.
// Only an active user with no passkey can be invited, so an invitation never bypasses recovery.
// Replacing the row kills the previous link, its transaction and any pending factors.
function invitationStatements(
  db: D1Database,
  inviter: Inviter,
  userId: string,
  tokenHash: Uint8Array<ArrayBuffer>,
  now: number,
) {
  const { tenantId, adminId, adminName, ip, userAgent } = inviter;
  return [
    db
      .prepare(
        "INSERT OR REPLACE INTO enrollment_invitations (tenant_id, user_id, token_hash, email, created_by, expires_at) " +
          "SELECT u.tenant_id, u.id, ?, u.email, ?, ? FROM users u " +
          "WHERE u.tenant_id = ? AND u.id = ? AND u.status = 'active' AND u.email IS NOT NULL " +
          "AND NOT EXISTS (SELECT 1 FROM credentials c WHERE c.tenant_id = u.tenant_id AND c.user_id = u.id) " +
          "RETURNING email",
      )
      .bind(tokenHash, adminId, now + INVITATION_TTL_MS, tenantId, userId),
    db
      .prepare(
        "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, created_at, ip_address, user_agent) " +
          "SELECT ?, ?, ?, ?, user_id, 'user_invited', ?, ?, ? FROM enrollment_invitations " +
          "WHERE tenant_id = ? AND token_hash = ?",
      )
      .bind(crypto.randomUUID(), tenantId, adminId, adminName, now, ip, userAgent, tenantId, tokenHash),
  ];
}

// tenantUrl is `<origin>/t/<slug>`. The raw token only goes into the emailed link.
function sendInvitation(env: Env, email: string, tenantUrl: string, token: string): Promise<void> {
  return sendMail(
    env,
    email,
    "Set up your account",
    "An administrator invited you to set up your account. Use this link within 24 hours. You need a device that supports passkeys and an authenticator app.",
    `${tenantUrl}/enroll#token=${token}`,
  );
}

enrollment.post("/users", authRateLimit, requireStepUp, async (c) => {
  const { tenantId, userId: adminId, username: adminName } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  const body = await readBody(c.req.raw);
  const invalid = (error: string) => c.json({ ok: false, error }, 400, NO_STORE);

  const username = parseText(body.username, USERNAME_MAX);
  if (!username) return invalid(`Username must be 1-${USERNAME_MAX} characters`);
  const fullName = parseText(body.fullName, FULL_NAME_MAX);
  if (!fullName) return invalid(`Full name must be 1-${FULL_NAME_MAX} characters`);
  const email = parseEmail(body.email);
  if (!email) return invalid("A valid email is required");
  const role = body.role;
  if (role !== "user" && role !== "admin") return invalid("Role must be user or admin");

  const id = crypto.randomUUID();
  const createdAt = Date.now();
  try {
    // The email stays unverified until the invitee completes enrollment from the emailed link.
    await c.env.DB.batch([
      c.env.DB
        .prepare(
          "INSERT INTO users (id, tenant_id, username, user_handle, created_at, email, role, full_name) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(id, tenantId, username, crypto.getRandomValues(new Uint8Array(32)), createdAt, email, role, fullName),
      c.env.DB
        .prepare(
          "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, created_at, ip_address, user_agent) " +
            "VALUES (?, ?, ?, ?, ?, 'user_created', ?, ?, ?)",
        )
        .bind(crypto.randomUUID(), tenantId, adminId, adminName, id, createdAt, ip, userAgent),
    ]);
  } catch (error) {
    const message = errorMessage(error);
    if (message.includes("users.username")) {
      return c.json({ ok: false, error: "Username already exists" }, 409, NO_STORE);
    }
    if (message.includes("users.email")) {
      return c.json({ ok: false, error: "Email already exists" }, 409, NO_STORE);
    }
    console.error(JSON.stringify({ msg: "admin user create failed", error: message }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
  return c.json({ ok: true, user: { id, username, fullName, email, role, createdAt } }, 201, NO_STORE);
});

enrollment.post("/users/:id/invitation", authRateLimit, requireStepUp, async (c) => {
  const { tenantId, userId: adminId, username: adminName } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  const userId = c.req.param("id") ?? "";
  const origin = expectedOrigin(c.env.RP_ORIGIN, c.req.url);
  if (origin.includes("*")) {
    return c.json({ ok: false, error: "Email links are unavailable for this origin" }, 503, NO_STORE);
  }

  const token = randomToken();
  const now = Date.now();
  const expiresAt = now + INVITATION_TTL_MS;
  let email: string;
  try {
    const tokenHash = await sha256(token);
    const [, invited] = await c.env.DB.batch<{ email: string }>([
      c.env.DB.prepare("DELETE FROM enrollment_invitations WHERE expires_at <= ?").bind(now),
      ...invitationStatements(c.env.DB, { tenantId, adminId, adminName, ip, userAgent }, userId, tokenHash, now),
    ]);
    const row = invited.results[0];
    if (!row) {
      const exists = await c.env.DB
        .prepare("SELECT 1 AS found FROM users WHERE tenant_id = ? AND id = ?")
        .bind(tenantId, userId)
        .first();
      return exists
        ? c.json({ ok: false, error: "This user cannot be invited" }, 409, NO_STORE)
        : c.json({ ok: false, error: "Unknown user" }, 404, NO_STORE);
    }
    email = row.email;
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin invitation failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }

  try {
    await sendInvitation(c.env, email, `${origin}/t/${c.req.param("slug")}`, token);
  } catch (error) {
    console.error(JSON.stringify({ msg: "invitation email failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "The invitation email could not be sent. Try again." }, 502, NO_STORE);
  }
  return c.json({ ok: true, expiresAt }, 200, NO_STORE);
});

// Invites 1 to BULK_MAX users in one request, so a group does not run into the rate limit. Every
// ID must belong to the tenant. A user who cannot be invited is skipped. The response lists each ID
// as sent, failed or skipped. A failed email keeps its new invitation, so sending again replaces it.
enrollment.post("/users/invitations", authRateLimit, requireStepUp, async (c) => {
  const { tenantId, userId: adminId, username: adminName } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  const body = await readBody(c.req.raw);
  const ids = parseUserIds(body.userIds);
  if (!ids) return c.json({ ok: false, error: `Provide 1-${BULK_MAX} distinct user IDs` }, 400, NO_STORE);
  const origin = expectedOrigin(c.env.RP_ORIGIN, c.req.url);
  if (origin.includes("*")) {
    return c.json({ ok: false, error: "Email links are unavailable for this origin" }, 503, NO_STORE);
  }

  const db = c.env.DB;
  const now = Date.now();
  const expiresAt = now + INVITATION_TTL_MS;
  const inviter = { tenantId, adminId, adminName, ip, userAgent };
  const invitees: { id: string; email: string; token: string }[] = [];
  const skipped: string[] = [];
  try {
    // User rows are never deleted, so this check still holds when the batch runs.
    const found = await db
      .prepare(
        "SELECT COUNT(*) AS matched FROM users t WHERE t.tenant_id = ? AND t.id IN (SELECT value FROM json_each(?))",
      )
      .bind(tenantId, JSON.stringify(ids))
      .first<{ matched: number }>();
    if (found?.matched !== ids.length) return c.json({ ok: false, error: "Unknown user" }, 404, NO_STORE);

    const users = await Promise.all(
      ids.map(async (id) => {
        const token = randomToken();
        return { id, token, tokenHash: await sha256(token) };
      }),
    );
    const results = await db.batch<{ email: string }>([
      db.prepare("DELETE FROM enrollment_invitations WHERE expires_at <= ?").bind(now),
      ...users.flatMap((user) => invitationStatements(db, inviter, user.id, user.tokenHash, now)),
    ]);
    users.forEach(({ id, token }, index) => {
      // Result 0 is the DELETE. Each user then has two results, the invitation row first.
      const row = results[1 + index * 2].results[0];
      if (row) invitees.push({ id, email: row.email, token });
      else skipped.push(id);
    });
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin bulk invitation failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }

  const tenantUrl = `${origin}/t/${c.req.param("slug")}`;
  const sent: string[] = [];
  const failed: string[] = [];
  // A few at a time: a Worker can wait on only six connections at once.
  for (let start = 0; start < invitees.length; start += MAIL_CONCURRENCY) {
    const group = invitees.slice(start, start + MAIL_CONCURRENCY);
    const delivered = await Promise.all(
      group.map(async ({ id, email, token }) => {
        try {
          await sendInvitation(c.env, email, tenantUrl, token);
          return true;
        } catch (error) {
          // The mail service's message may repeat the address or the link.
          const message = errorMessage(error).replaceAll(email, "[address]").replaceAll(token, "[token]");
          console.error(JSON.stringify({ msg: "bulk invitation email failed", userId: id, error: message }));
          return false;
        }
      }),
    );
    group.forEach(({ id }, index) => (delivered[index] ? sent : failed).push(id));
  }
  return c.json({ ok: true, sent, failed, skipped, expiresAt }, 200, NO_STORE);
});
