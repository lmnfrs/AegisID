import type { Context } from "hono";
import { errorMessage } from "./webauthn-db";

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };
const DAY_MS = 86_400_000;
const EVENT_KINDS = [
  "sign_in", "oidc_authorized", "oidc_client_registered", "passkey_recovered",
  "user_created", "user_invited", "user_enrolled",
  "recovery_issued", "recovery_cancelled", "recovery_request_dismissed",
  "user_suspended", "user_reactivated", "admin_granted", "admin_revoked",
  "oidc_client_updated", "oidc_client_disabled", "oidc_client_enabled",
  "tenant_contact_updated",
] as const;

type EventPageRow = {
  page: number;
  total: number;
  id: string | null;
  kind: (typeof EVENT_KINDS)[number];
  created_at: number;
  actor_user_id: string;
  actor_name: string;
  subject_user_id: string | null;
  country: string | null;
  passkey_name: string | null;
  authenticator_attachment: "platform" | "cross-platform" | null;
  service_id: string | null;
  service_name: string | null;
  ip_address: string | null;
  user_agent: string | null;
};

export async function listActivityEvents(c: Context<{ Bindings: Env }>, audience: "user" | "admin") {
  const { tenantId, userId } = c.get("session");
  const query = c.req.query();
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 10);
  const date = query.date ?? "";
  const dateStart = date ? Date.parse(date) : 0;
  const sort = query.sort ?? "newest";
  const kind = query.kind ?? "";
  const status = query.status ?? "";
  const search = query.q?.trim() ?? "";

  if (
    !Number.isSafeInteger(page) || page < 1 ||
    !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
    (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(dateStart) ||
      new Date(dateStart).toISOString().slice(0, 10) !== date)) ||
    (sort !== "newest" && sort !== "oldest") ||
    (kind && !EVENT_KINDS.some((candidate) => candidate === kind)) ||
    (status && status !== "success" && status !== "failed") || search.length > 256
  ) {
    return c.json({ ok: false, error: "Invalid log query" }, 400, NO_STORE);
  }

  const filters = ["tenant_id = ?"];
  const bindings: (string | number)[] = [tenantId];
  if (audience === "user") {
    filters.push("subject_user_id = ?", "kind IN ('sign_in', 'oidc_authorized')");
    bindings.push(userId);
  }
  if (date) {
    filters.push("created_at >= ? AND created_at < ?");
    bindings.push(dateStart, dateStart + DAY_MS);
  }
  if (kind) {
    filters.push("kind = ?");
    bindings.push(kind);
  }
  // All recorded events are successful operations.
  if (status === "failed") filters.push("0");
  if (search && audience === "admin") {
    filters.push(`(instr(lower(id), lower(?)) > 0 OR instr(lower(actor_name), lower(?)) > 0
      OR instr(lower(actor_user_id), lower(?)) > 0 OR instr(lower(service_id), lower(?)) > 0
      OR instr(lower(service_name), lower(?)) > 0 OR instr(lower(kind), lower(?)) > 0
      OR instr(CASE kind WHEN 'sign_in' THEN 'sign in'
        WHEN 'oidc_authorized' THEN 'oidc authorized'
        WHEN 'oidc_client_registered' THEN 'oidc client registered'
        WHEN 'passkey_recovered' THEN 'passkey recovered'
        WHEN 'user_created' THEN 'user created'
        WHEN 'user_invited' THEN 'user invited'
        WHEN 'user_enrolled' THEN 'user enrolled'
        WHEN 'recovery_issued' THEN 'recovery issued'
        WHEN 'recovery_cancelled' THEN 'recovery cancelled'
        WHEN 'recovery_request_dismissed' THEN 'recovery request dismissed'
        WHEN 'user_suspended' THEN 'user disabled'
        WHEN 'user_reactivated' THEN 'user enabled'
        WHEN 'admin_granted' THEN 'admin role granted'
        WHEN 'admin_revoked' THEN 'admin role revoked'
        WHEN 'oidc_client_updated' THEN 'app updated'
        WHEN 'oidc_client_disabled' THEN 'app disabled'
        WHEN 'oidc_client_enabled' THEN 'app enabled'
        WHEN 'tenant_contact_updated' THEN 'contact details updated' ELSE '' END, lower(?)) > 0)`);
    bindings.push(search, search, search, search, search, search, search);
  }

  const where = filters.join(" AND ");
  const direction = sort === "oldest" ? "ASC" : "DESC";
  try {
    const { results } = await c.env.DB.prepare(`
      WITH totals AS (
        SELECT COUNT(*) AS total FROM activity_events WHERE ${where}
      ),
      pagination AS MATERIALIZED (
        SELECT total, min(?, max(1, CAST((total + ? - 1) / ? AS INTEGER))) AS page FROM totals
      ),
      page_events AS (
        SELECT id, kind, created_at, actor_user_id, actor_name, subject_user_id, country, passkey_name,
               authenticator_attachment, service_id, service_name, ip_address, user_agent
        FROM activity_events WHERE ${where}
        ORDER BY created_at ${direction}, id ${direction}
        LIMIT ? OFFSET (SELECT (page - 1) * ? FROM pagination)
      )
      SELECT p.total, p.page, e.* FROM pagination p LEFT JOIN page_events e ON 1 = 1
      ORDER BY e.created_at ${direction}, e.id ${direction}
    `).bind(...bindings, page, pageSize, pageSize, ...bindings, pageSize, pageSize).all<EventPageRow>();

    const events = results.filter((row) => row.id !== null).map((row) => ({
      id: row.id,
      kind: row.kind,
      createdAt: row.created_at,
      country: row.country,
      passkeyName: row.passkey_name,
      authenticatorAttachment: row.authenticator_attachment,
      serviceId: row.service_id,
      serviceName: row.service_name,
      ...(audience === "admin" ? {
        actorUserId: row.actor_user_id,
        actorName: row.actor_name,
        subjectUserId: row.subject_user_id,
        ipAddress: row.ip_address,
        userAgent: row.user_agent,
      } : {}),
    }));
    return c.json({ ok: true, events, total: results[0].total, page: results[0].page, pageSize }, 200, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "activity events read failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
}
