import { Hono } from "hono";
import { randomToken, sha256 } from "../lib/crypto";
import { RECOVERY_TOKEN_TTL_SECONDS } from "../lib/jwt";
import { expectedOrigin } from "../lib/origin";
import { authRateLimit } from "../lib/ratelimit";
import { requestDetails } from "../lib/request-details";
import { requireStepUp } from "../lib/stepup";
import { errorMessage } from "../lib/webauthn-db";
import { RECOVERY_REQUEST_TTL_MS, sendMail } from "../recover/shared";

// Admin assisted recovery (ADR 0011) and the recovery requests users file for it. Mounted on the
// admin router, which applies requireSession and requireAdmin. Issuing also needs step-up. Listing
// and dismissing recovery requests need no step-up. The link token is only ever emailed to the
// user: no response or log carries it.
export const recoveries = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
const LINK_TTL_MS = 15 * 60 * 1000;
// An opened recovery lasts as long as the grant issued for it.
const OPENED_TTL_MS = RECOVERY_TOKEN_TTL_SECONDS * 1000;
const STATUSES = ["pending", "opened", "completed", "cancelled", "expired"];
// Pending or opened. Binds: now, now.
export const UNFINISHED =
  "completed_at IS NULL AND cancelled_at IS NULL AND " +
  `((opened_at IS NULL AND expires_at > ?) OR (opened_at IS NOT NULL AND opened_at + ${OPENED_TTL_MS} > ?))`;

type RecoveryPageRow = {
  page: number;
  total: number;
  id: string | null;
  user_id: string;
  username: string;
  full_name: string | null;
  email: string | null;
  created_by: string;
  created_by_name: string;
  created_at: number;
  expires_at: number;
  opened_at: number | null;
  completed_at: number | null;
  cancelled_at: number | null;
  status: string;
};

type RecoveryRequestPageRow = {
  page: number;
  total: number;
  id: string | null;
  user_id: string;
  username: string;
  full_name: string | null;
  email: string | null;
  created_at: number;
};

recoveries.post("/users/:id/recovery", authRateLimit, requireStepUp, async (c) => {
  const { tenantId, userId: adminId, username: adminName } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  const userId = c.req.param("id");
  const origin = expectedOrigin(c.env.RP_ORIGIN, c.req.url);
  if (origin.includes("*")) {
    return c.json({ ok: false, error: "Email links are unavailable for this origin" }, 503, NO_STORE);
  }

  const id = crypto.randomUUID();
  const token = randomToken();
  const now = Date.now();
  const expiresAt = now + LINK_TTL_MS;
  // Every statement after the insert depends on the new row, so a refused request changes nothing.
  const issued = "EXISTS (SELECT 1 FROM assisted_recoveries WHERE id = ? AND tenant_id = ?)";
  let email: string;
  try {
    const results = await c.env.DB.batch<{ email: string }>([
      c.env.DB
        .prepare(
          "INSERT INTO assisted_recoveries " +
            "(id, tenant_id, user_id, token_hash, created_by, created_by_name, created_at, expires_at) " +
            "SELECT ?, u.tenant_id, u.id, ?, ?, ?, ?, ? FROM users u " +
            "WHERE u.tenant_id = ? AND u.id = ? AND u.id != ? AND u.status = 'active' " +
            "AND u.email IS NOT NULL AND u.email_verified_at IS NOT NULL " +
            "AND EXISTS (SELECT 1 FROM credentials c WHERE c.tenant_id = u.tenant_id AND c.user_id = u.id)",
        )
        .bind(id, await sha256(token), adminId, adminName, now, expiresAt, tenantId, userId, adminId),
      c.env.DB
        .prepare(
          "UPDATE assisted_recoveries SET cancelled_at = ? WHERE tenant_id = ? AND user_id = ? AND id != ? " +
            `AND ${UNFINISHED} AND ${issued}`,
        )
        .bind(now, tenantId, userId, id, now, now, id, tenantId),
      c.env.DB
        .prepare(
          "DELETE FROM recovery_grants WHERE tenant_id = ? AND user_id = ? " +
            `AND assisted_recovery_id IS NOT NULL AND ${issued}`,
        )
        .bind(tenantId, userId, id, tenantId),
      c.env.DB
        .prepare(
          "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, created_at, ip_address, user_agent) " +
            "SELECT ?, tenant_id, ?, ?, user_id, 'recovery_issued', ?, ?, ? FROM assisted_recoveries " +
            "WHERE id = ? AND tenant_id = ?",
        )
        .bind(crypto.randomUUID(), adminId, adminName, now, ip, userAgent, id, tenantId),
      c.env.DB
        .prepare(
          "SELECT u.email FROM assisted_recoveries r " +
            "JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.user_id WHERE r.id = ? AND r.tenant_id = ?",
        )
        .bind(id, tenantId),
    ]);
    const row = results[4].results[0];
    if (!row) {
      const exists = await c.env.DB
        .prepare("SELECT 1 AS found FROM users WHERE tenant_id = ? AND id = ?")
        .bind(tenantId, userId)
        .first();
      return exists
        ? c.json({ ok: false, error: "This user cannot be recovered" }, 409, NO_STORE)
        : c.json({ ok: false, error: "Unknown user" }, 404, NO_STORE);
    }
    email = row.email;
  } catch (error) {
    console.error(JSON.stringify({ msg: "assisted recovery issue failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }

  try {
    await sendMail(
      c.env,
      email,
      "Recover your account",
      "An administrator started account recovery for you. This link works once, within 15 minutes. Using it will replace all your passkeys and your authenticator app. If you did not expect this, contact your administrator.",
      `${origin}/t/${c.req.param("slug")}/recovery#assist=${token}`,
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "assisted recovery email failed", error: errorMessage(error) }));
    try {
      await c.env.DB.batch([
        c.env.DB
          .prepare(
            "UPDATE assisted_recoveries SET cancelled_at = ? " +
              "WHERE tenant_id = ? AND id = ? AND completed_at IS NULL AND cancelled_at IS NULL",
          )
          .bind(Date.now(), tenantId, id),
        c.env.DB
          .prepare("DELETE FROM recovery_grants WHERE tenant_id = ? AND assisted_recovery_id = ?")
          .bind(tenantId, id),
      ]);
    } catch (cancelError) {
      console.error(JSON.stringify({ msg: "assisted recovery cleanup failed", error: errorMessage(cancelError) }));
    }
    return c.json({ ok: false, error: "The recovery email could not be sent. Try again." }, 502, NO_STORE);
  }
  try {
    await c.env.DB
      .prepare("DELETE FROM recovery_requests WHERE tenant_id = ? AND user_id = ?")
      .bind(tenantId, userId)
      .run();
  } catch (error) {
    console.error(JSON.stringify({ msg: "recovery request close failed", error: errorMessage(error) }));
  }
  return c.json({ ok: true, id, expiresAt }, 200, NO_STORE);
});

recoveries.get("/recoveries", async (c) => {
  const { tenantId } = c.get("session");
  const query = c.req.query();
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 10);
  const status = query.status ?? "";
  const search = query.q?.trim() ?? "";

  if (
    !Number.isSafeInteger(page) || page < 1 ||
    !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
    (status && !STATUSES.includes(status)) || search.length > 256
  ) {
    return c.json({ ok: false, error: "Invalid recoveries query" }, 400, NO_STORE);
  }

  const filters = ["1"];
  const bindings: string[] = [];
  if (status) {
    filters.push("status = ?");
    bindings.push(status);
  }
  if (search) {
    filters.push(
      "(instr(lower(username), lower(?)) > 0 OR instr(lower(full_name), lower(?)) > 0 " +
      "OR instr(lower(email), lower(?)) > 0 OR instr(lower(created_by_name), lower(?)) > 0)",
    );
    bindings.push(search, search, search, search);
  }

  const now = Date.now();
  try {
    const { results } = await c.env.DB
      .prepare(`
        WITH scoped AS (
          SELECT r.id, r.user_id, u.username, u.full_name, u.email, r.created_by, r.created_by_name,
                 r.created_at, r.expires_at, r.opened_at, r.completed_at, r.cancelled_at,
                 CASE
                   WHEN r.completed_at IS NOT NULL THEN 'completed'
                   WHEN r.cancelled_at IS NOT NULL THEN 'cancelled'
                   WHEN r.opened_at IS NOT NULL THEN
                     CASE WHEN ? < r.opened_at + ${OPENED_TTL_MS} THEN 'opened' ELSE 'expired' END
                   WHEN ? < r.expires_at THEN 'pending'
                   ELSE 'expired'
                 END AS status
          FROM assisted_recoveries r JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.user_id
          WHERE r.tenant_id = ?
        ),
        filtered AS (
          SELECT * FROM scoped WHERE ${filters.join(" AND ")}
        ),
        totals AS (
          SELECT COUNT(*) AS total FROM filtered
        ),
        pagination AS MATERIALIZED (
          SELECT total, min(?, max(1, CAST((total + ? - 1) / ? AS INTEGER))) AS page FROM totals
        ),
        page_rows AS (
          SELECT * FROM filtered ORDER BY created_at DESC, id DESC
          LIMIT ? OFFSET (SELECT (page - 1) * ? FROM pagination)
        )
        SELECT p.total, p.page, r.* FROM pagination p LEFT JOIN page_rows r ON 1 = 1
        ORDER BY r.created_at DESC, r.id DESC
      `)
      .bind(now, now, tenantId, ...bindings, page, pageSize, pageSize, pageSize, pageSize)
      .all<RecoveryPageRow>();

    return c.json(
      {
        ok: true,
        recoveries: results.filter((row) => row.id !== null).map((row) => ({
          id: row.id,
          userId: row.user_id,
          username: row.username,
          fullName: row.full_name,
          email: row.email,
          createdBy: row.created_by,
          createdByName: row.created_by_name,
          createdAt: row.created_at,
          expiresAt: row.expires_at,
          openedAt: row.opened_at,
          completedAt: row.completed_at,
          cancelledAt: row.cancelled_at,
          status: row.status,
        })),
        total: results[0].total,
        page: results[0].page,
        pageSize,
      },
      200,
      NO_STORE,
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin recoveries list failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});

recoveries.get("/recovery-requests", async (c) => {
  const { tenantId } = c.get("session");
  const query = c.req.query();
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 10);

  if (
    !Number.isSafeInteger(page) || page < 1 ||
    !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100
  ) {
    return c.json({ ok: false, error: "Invalid recovery requests query" }, 400, NO_STORE);
  }

  const cutoff = Date.now() - RECOVERY_REQUEST_TTL_MS;
  try {
    const { results } = await c.env.DB
      .prepare(`
        WITH scoped AS (
          SELECT r.id, r.user_id, u.username, u.full_name, u.email, r.created_at
          FROM recovery_requests r JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.user_id
          WHERE r.tenant_id = ? AND r.created_at > ?
            AND u.status = 'active' AND u.email IS NOT NULL AND u.email_verified_at IS NOT NULL
            AND EXISTS (SELECT 1 FROM credentials c WHERE c.tenant_id = u.tenant_id AND c.user_id = u.id)
        ),
        totals AS (
          SELECT COUNT(*) AS total FROM scoped
        ),
        pagination AS MATERIALIZED (
          SELECT total, min(?, max(1, CAST((total + ? - 1) / ? AS INTEGER))) AS page FROM totals
        ),
        page_rows AS (
          SELECT * FROM scoped ORDER BY created_at ASC, id ASC
          LIMIT ? OFFSET (SELECT (page - 1) * ? FROM pagination)
        )
        SELECT p.total, p.page, r.* FROM pagination p LEFT JOIN page_rows r ON 1 = 1
        ORDER BY r.created_at ASC, r.id ASC
      `)
      .bind(tenantId, cutoff, page, pageSize, pageSize, pageSize, pageSize)
      .all<RecoveryRequestPageRow>();

    return c.json(
      {
        ok: true,
        requests: results.filter((row) => row.id !== null).map((row) => ({
          id: row.id,
          userId: row.user_id,
          username: row.username,
          fullName: row.full_name,
          email: row.email,
          createdAt: row.created_at,
        })),
        total: results[0].total,
        page: results[0].page,
        pageSize,
      },
      200,
      NO_STORE,
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin recovery requests list failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});

// No step-up: cancelling only removes access.
recoveries.post("/recoveries/:id/cancel", authRateLimit, async (c) => {
  const { tenantId, userId: adminId, username: adminName } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  const id = c.req.param("id");
  const now = Date.now();
  const target = `FROM assisted_recoveries WHERE tenant_id = ? AND id = ? AND ${UNFINISHED}`;
  try {
    // The event and grant delete run first, under the same condition as the update, so only the
    // request that cancels the row records it.
    const results = await c.env.DB.batch([
      c.env.DB
        .prepare(
          "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, created_at, ip_address, user_agent) " +
            `SELECT ?, tenant_id, ?, ?, user_id, 'recovery_cancelled', ?, ?, ? ${target}`,
        )
        .bind(crypto.randomUUID(), adminId, adminName, now, ip, userAgent, tenantId, id, now, now),
      c.env.DB
        .prepare(`DELETE FROM recovery_grants WHERE tenant_id = ? AND assisted_recovery_id IN (SELECT id ${target})`)
        .bind(tenantId, tenantId, id, now, now),
      c.env.DB
        .prepare(`UPDATE assisted_recoveries SET cancelled_at = ? WHERE tenant_id = ? AND id = ? AND ${UNFINISHED}`)
        .bind(now, tenantId, id, now, now),
    ]);
    if (results[2].meta.changes !== 1) {
      const exists = await c.env.DB
        .prepare("SELECT 1 AS found FROM assisted_recoveries WHERE tenant_id = ? AND id = ?")
        .bind(tenantId, id)
        .first();
      return exists
        ? c.json({ ok: false, error: "This recovery is already finished" }, 409, NO_STORE)
        : c.json({ ok: false, error: "Unknown recovery" }, 404, NO_STORE);
    }
  } catch (error) {
    console.error(JSON.stringify({ msg: "assisted recovery cancel failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
  return c.json({ ok: true }, 200, NO_STORE);
});

// No step-up: dismissing changes no account access.
recoveries.post("/recovery-requests/:id/dismiss", authRateLimit, async (c) => {
  const { tenantId, userId: adminId, username: adminName } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  const id = c.req.param("id");
  const now = Date.now();
  const cutoff = now - RECOVERY_REQUEST_TTL_MS;
  const target = "FROM recovery_requests WHERE tenant_id = ? AND id = ? AND created_at > ?";
  try {
    // The event runs first, under the same condition as the delete, so only the request that
    // removes the row records it.
    const results = await c.env.DB.batch([
      c.env.DB
        .prepare(
          "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, created_at, ip_address, user_agent) " +
            `SELECT ?, tenant_id, ?, ?, user_id, 'recovery_request_dismissed', ?, ?, ? ${target}`,
        )
        .bind(crypto.randomUUID(), adminId, adminName, now, ip, userAgent, tenantId, id, cutoff),
      c.env.DB
        .prepare(`DELETE ${target}`)
        .bind(tenantId, id, cutoff),
    ]);
    if (results[1].meta.changes !== 1) {
      return c.json({ ok: false, error: "Unknown request" }, 404, NO_STORE);
    }
  } catch (error) {
    console.error(JSON.stringify({ msg: "recovery request dismiss failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
  return c.json({ ok: true }, 200, NO_STORE);
});
