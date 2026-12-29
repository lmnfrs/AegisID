import { Hono } from "hono";
import { errorMessage } from "../lib/webauthn-db";

export const users = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
const DAY_MS = 86_400_000;
const HAS_PASSKEY = "EXISTS (SELECT 1 FROM credentials c WHERE c.tenant_id = u.tenant_id AND c.user_id = u.id)";

type UserPageRow = {
  page: number;
  total: number;
  active_admin_count: number;
  id: string | null;
  username: string;
  full_name: string | null;
  email: string | null;
  email_verified_at: number | null;
  role: string;
  status: "active" | "suspended";
  created_at: number;
  totp_enrolled_at: number | null;
  passkey_count: number;
  last_login_at: number | null;
};

users.get("/users", async (c) => {
  const { tenantId } = c.get("session");
  const query = c.req.query();
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 10);
  const search = query.q?.trim() ?? "";
  const date = query.date ?? "";
  const role = query.role ?? "";
  const status = query.status ?? "";
  const dateStart = date ? Date.parse(date) : 0;

  if (
    !Number.isSafeInteger(page) || page < 1 ||
    !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
    (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(dateStart) ||
      new Date(dateStart).toISOString().slice(0, 10) !== date)) ||
    (role && role !== "admin" && role !== "user") ||
    (status && status !== "active" && status !== "pending_enrollment" && status !== "disabled")
  ) {
    return c.json({ ok: false, error: "Invalid users query" }, 400, NO_STORE);
  }

  const filters = ["u.tenant_id = ?"];
  const bindings: (string | number)[] = [tenantId];
  if (search) {
    filters.push(
      "(instr(lower(COALESCE(NULLIF(trim(u.full_name), ''), u.username)), lower(?)) > 0 " +
      "OR instr(lower(u.email), lower(?)) > 0 OR instr(lower(u.id), lower(?)) > 0)",
    );
    bindings.push(search, search, search);
  }
  if (date) {
    filters.push("u.created_at >= ? AND u.created_at < ?");
    bindings.push(dateStart, dateStart + DAY_MS);
  }
  if (role) {
    filters.push("u.role = ?");
    bindings.push(role);
  }
  if (status === "disabled") {
    filters.push("u.status = 'suspended'");
  } else if (status) {
    filters.push("u.status = 'active'", status === "active" ? HAS_PASSKEY : `NOT ${HAS_PASSKEY}`);
  }

  const where = filters.join(" AND ");
  try {
    const { results } = await c.env.DB
      .prepare(`
        WITH totals AS (
          SELECT (SELECT COUNT(*) FROM users u WHERE ${where}) AS total,
                 (SELECT COUNT(*) FROM users u
                  WHERE u.tenant_id = ? AND u.role = 'admin' AND u.status = 'active'
                    AND ${HAS_PASSKEY}) AS active_admin_count
        ),
        pagination AS MATERIALIZED (
          SELECT total, active_admin_count, min(?, max(1, CAST((total + ? - 1) / ? AS INTEGER))) AS page
          FROM totals
        ),
        page_users AS (
          SELECT u.* FROM users u WHERE ${where}
          ORDER BY u.created_at DESC, u.id LIMIT ?
          OFFSET (SELECT (page - 1) * ? FROM pagination)
        )
        SELECT p.total, p.active_admin_count, p.page,
               u.id, u.username, u.full_name, u.email, u.email_verified_at, u.role, u.status, u.created_at, u.totp_enrolled_at,
               (SELECT COUNT(*) FROM credentials c
                WHERE c.tenant_id = u.tenant_id AND c.user_id = u.id) AS passkey_count,
               (SELECT MAX(s.created_at) FROM sessions s
                WHERE s.tenant_id = u.tenant_id AND s.user_id = u.id) AS last_login_at
        FROM pagination p LEFT JOIN page_users u ON 1 = 1
        ORDER BY u.created_at DESC, u.id
      `)
      .bind(...bindings, tenantId, page, pageSize, pageSize, ...bindings, pageSize, pageSize)
      .all<UserPageRow>();

    return c.json(
      {
        ok: true,
        total: results[0].total,
        activeAdminCount: results[0].active_admin_count,
        page: results[0].page,
        pageSize,
        users: results.filter((user) => user.id !== null).map((user) => ({
          id: user.id,
          username: user.username,
          fullName: user.full_name,
          email: user.email,
          emailVerified: user.email_verified_at !== null,
          role: user.role === "admin" ? "admin" : "user",
          status: user.status,
          createdAt: user.created_at,
          totpEnabled: user.totp_enrolled_at !== null,
          passkeyCount: user.passkey_count,
          lastLoginAt: user.last_login_at,
        })),
      },
      200,
      NO_STORE,
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin users list failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});
