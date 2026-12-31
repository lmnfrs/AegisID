import { Hono } from "hono";
import { authRateLimit } from "../lib/ratelimit";
import { requestDetails } from "../lib/request-details";
import { requireStepUp } from "../lib/stepup";
import { errorMessage, readBody } from "../lib/webauthn-db";
import { UNFINISHED } from "./recoveries";

// Account suspension and role changes (ADR 0012). Mounted on the admin router, which applies
// requireSession and requireAdmin. Both routes also need step-up.
export const accounts = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
export const BULK_MAX = 50;
const USER_ID_MAX = 64;
// Same layout as the client ID in migration 0010.
export const EVENT_ID =
  "lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || " +
  "substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))";
// The acting admin is still an active admin of the tenant. Binds: tenantId, adminId.
const ACTOR_IS_ADMIN =
  "EXISTS (SELECT 1 FROM users a WHERE a.tenant_id = ? AND a.id = ? AND a.role = 'admin' AND a.status = 'active')";
// Every listed ID belongs to the tenant. Binds: tenantId, idsJson, count.
const ALL_IN_TENANT =
  "(SELECT COUNT(*) FROM users t WHERE t.tenant_id = ? AND t.id IN (SELECT value FROM json_each(?))) = ?";
// Repeated in every statement of a status batch, so a refused request changes nothing.
// Binds: tenantId, adminId, tenantId, idsJson, count.
const OK_TO_RUN = `${ACTOR_IS_ADMIN} AND ${ALL_IN_TENANT}`;

// A list of 1 to BULK_MAX distinct user IDs, or null. Also used by enrollment.ts.
export function parseUserIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > BULK_MAX) return null;
  const ids = value.filter(
    (id): id is string => typeof id === "string" && id.length >= 1 && id.length <= USER_ID_MAX,
  );
  return ids.length === value.length && new Set(ids).size === ids.length ? ids : null;
}

accounts.post("/users/status", authRateLimit, requireStepUp, async (c) => {
  const { tenantId, userId: adminId, username: adminName } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  const body = await readBody(c.req.raw);
  const ids = parseUserIds(body.userIds);
  if (!ids) return c.json({ ok: false, error: "Provide 1-50 distinct user IDs" }, 400, NO_STORE);
  const status = body.status;
  if (status !== "active" && status !== "suspended") {
    return c.json({ ok: false, error: "Status must be active or suspended" }, 400, NO_STORE);
  }
  if (ids.includes(adminId)) {
    return c.json({ ok: false, error: "You cannot change your own account" }, 409, NO_STORE);
  }

  const db = c.env.DB;
  const now = Date.now();
  const idsJson = JSON.stringify(ids);
  const gate = [tenantId, adminId, tenantId, idsJson, ids.length];
  const kind = status === "suspended" ? "user_suspended" : "user_reactivated";
  // Suspending only changes active users. Binds: tenantId, idsJson.
  const targets =
    "SELECT t.id FROM users t WHERE t.tenant_id = ? AND t.status = 'active' AND t.id IN (SELECT value FROM json_each(?))";
  // The statements run in order, so the gate and the status comparisons see the status from before the batch.
  const statements = [
    db
      .prepare(
        "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, created_at, ip_address, user_agent) " +
          `SELECT ${EVENT_ID}, u.tenant_id, ?, ?, u.id, ?, ?, ?, ? FROM users u ` +
          `WHERE u.tenant_id = ? AND u.id IN (SELECT value FROM json_each(?)) AND u.status != ? AND ${OK_TO_RUN}`,
      )
      .bind(adminId, adminName, kind, now, ip, userAgent, tenantId, idsJson, status, ...gate),
    ...(status === "suspended"
      ? [
        db
          .prepare(`DELETE FROM sessions WHERE tenant_id = ? AND user_id IN (${targets}) AND ${OK_TO_RUN}`)
          .bind(tenantId, tenantId, idsJson, ...gate),
        db
          .prepare(`DELETE FROM auth_codes WHERE tenant_id = ? AND user_id IN (${targets}) AND ${OK_TO_RUN}`)
          .bind(tenantId, tenantId, idsJson, ...gate),
        db
          .prepare(`DELETE FROM recovery_tokens WHERE tenant_id = ? AND user_id IN (${targets}) AND ${OK_TO_RUN}`)
          .bind(tenantId, tenantId, idsJson, ...gate),
        db
          .prepare(`DELETE FROM recovery_grants WHERE tenant_id = ? AND user_id IN (${targets}) AND ${OK_TO_RUN}`)
          .bind(tenantId, tenantId, idsJson, ...gate),
        db
          .prepare(
            `DELETE FROM enrollment_invitations WHERE tenant_id = ? AND user_id IN (${targets}) AND ${OK_TO_RUN}`,
          )
          .bind(tenantId, tenantId, idsJson, ...gate),
        db
          .prepare(
            "UPDATE assisted_recoveries SET cancelled_at = ? WHERE tenant_id = ? AND user_id IN (" +
              `${targets}) AND ${UNFINISHED} AND ${OK_TO_RUN}`,
          )
          .bind(now, tenantId, tenantId, idsJson, now, now, ...gate),
      ]
      : []),
    db
      .prepare(
        "UPDATE users SET status = ? WHERE tenant_id = ? AND status != ? " +
          `AND id IN (SELECT value FROM json_each(?)) AND ${OK_TO_RUN}`,
      )
      .bind(status, tenantId, status, idsJson, ...gate),
    db
      .prepare(
        `SELECT ${ACTOR_IS_ADMIN} AS admin, ` +
          "(SELECT COUNT(*) FROM users t WHERE t.tenant_id = ? AND t.id IN (SELECT value FROM json_each(?))) AS matched",
      )
      .bind(tenantId, adminId, tenantId, idsJson),
  ];

  try {
    const results = await db.batch<{ admin: number; matched: number }>(statements);
    const check = results[results.length - 1].results[0];
    if (!check.admin) return c.json({ ok: false, error: "Forbidden" }, 403, NO_STORE);
    if (check.matched !== ids.length) return c.json({ ok: false, error: "Unknown user" }, 404, NO_STORE);
    return c.json({ ok: true, changed: results[results.length - 2].meta.changes }, 200, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin user status change failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});

accounts.post("/users/:id/role", authRateLimit, requireStepUp, async (c) => {
  const { tenantId, userId: adminId, username: adminName } = c.get("session");
  const userId = c.req.param("id");
  const { ip, userAgent } = requestDetails(c);
  const body = await readBody(c.req.raw);
  const role = body.role;
  if (role !== "admin" && role !== "user") {
    return c.json({ ok: false, error: "Role must be user or admin" }, 400, NO_STORE);
  }
  if (userId === adminId) {
    return c.json({ ok: false, error: "You cannot change your own account" }, 409, NO_STORE);
  }

  const now = Date.now();
  const kind = role === "admin" ? "admin_granted" : "admin_revoked";
  try {
    // Both writes require the acting admin to be active at that moment. The actor cannot be the
    // target, so the tenant always keeps one active admin, even when two admins act on each other.
    const results = await c.env.DB.batch<{ admin: number; matched: number }>([
      c.env.DB
        .prepare(
          "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, created_at, ip_address, user_agent) " +
            `SELECT ${EVENT_ID}, u.tenant_id, ?, ?, u.id, ?, ?, ?, ? FROM users u ` +
            `WHERE u.tenant_id = ? AND u.id = ? AND u.role != ? AND ${ACTOR_IS_ADMIN}`,
        )
        .bind(adminId, adminName, kind, now, ip, userAgent, tenantId, userId, role, tenantId, adminId),
      c.env.DB
        .prepare(`UPDATE users SET role = ? WHERE tenant_id = ? AND id = ? AND role != ? AND ${ACTOR_IS_ADMIN}`)
        .bind(role, tenantId, userId, role, tenantId, adminId),
      c.env.DB
        .prepare(
          `SELECT ${ACTOR_IS_ADMIN} AS admin, ` +
            "(SELECT COUNT(*) FROM users t WHERE t.tenant_id = ? AND t.id = ?) AS matched",
        )
        .bind(tenantId, adminId, tenantId, userId),
    ]);
    const check = results[2].results[0];
    if (check.matched !== 1) return c.json({ ok: false, error: "Unknown user" }, 404, NO_STORE);
    if (!check.admin) return c.json({ ok: false, error: "Forbidden" }, 403, NO_STORE);
    return c.json({ ok: true, changed: results[1].meta.changes === 1 }, 200, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin user role change failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});
