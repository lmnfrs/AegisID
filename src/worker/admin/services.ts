import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { errorMessage } from "../lib/webauthn-db";
import { SUPPORTED_SCOPE_IDS } from "../oidc/shared";

export const services = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
const DAY_MS = 86_400_000;

function validRedirectUri(value: string): boolean {
  if (value.length > 2048 || /[\s\p{Cc}\\*#]/u.test(value) || !/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    const authority = value.slice(value.indexOf("//") + 2).split(/[/?#]/, 1)[0];
    return authority.length > 0 && !authority.includes("@") && !url.username && !url.password &&
      (url.protocol === "https:" || (url.protocol === "http:" &&
        /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(authority)));
  } catch {
    return false;
  }
}

services.post("/services", bodyLimit({
  maxSize: 8192,
  onError: (c) => c.json({ ok: false, error: "Request body is too large" }, 413, NO_STORE),
}), async (c) => {
  const input: unknown = await c.req.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return c.json({ ok: false, error: "Expected a JSON object" }, 400, NO_STORE);
  }
  const fields = input as Record<string, unknown>;
  if (Object.keys(fields).some((key) => !["name", "clientId", "redirectUri", "scopeIds"].includes(key)) ||
    typeof fields.name !== "string" || typeof fields.clientId !== "string" ||
    typeof fields.redirectUri !== "string") {
    return c.json({ ok: false, error: "Provide name, clientId and redirectUri as strings" }, 400, NO_STORE);
  }
  const name = fields.name.trim();
  const clientId = fields.clientId;
  const redirectUri = fields.redirectUri.trim();
  if (name.length < 1 || name.length > 120) {
    return c.json({ ok: false, error: "Name must be 1–120 characters" }, 400, NO_STORE);
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(clientId)) {
    return c.json({ ok: false, error: "Client ID must be 3–64 lowercase letters, digits, dots, underscores or hyphens, starting with a letter or digit" }, 400, NO_STORE);
  }
  if (!validRedirectUri(redirectUri)) {
    return c.json({ ok: false, error: "Redirect URI must be a valid HTTPS URL, or an HTTP URL on localhost or loopback, without credentials, wildcards or a fragment" }, 400, NO_STORE);
  }
  const scopeIds = fields.scopeIds === undefined ? [...SUPPORTED_SCOPE_IDS] : fields.scopeIds;
  if (!Array.isArray(scopeIds) || scopeIds.some((id) => typeof id !== "number" || !SUPPORTED_SCOPE_IDS.includes(id)) ||
    new Set(scopeIds).size !== scopeIds.length || !scopeIds.includes(0)) {
    return c.json({ ok: false, error: "Scope IDs must be distinct supported IDs and include openid" }, 400, NO_STORE);
  }
  const orderedScopeIds = [0, ...scopeIds.filter((id) => id !== 0)];
  const scopeSlots = orderedScopeIds.map((scopeId, slot) => ({ slot, scopeId }));
  const sortedScopeIds = [...scopeIds].sort((a, b) => a - b);

  const createdAt = Date.now();
  const clientUuid = crypto.randomUUID();
  const { tenantId, userId, username } = c.get("session");
  try {
    const [result] = await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO oidc_clients (tenant_id, client_id, name, redirect_uri, created_at, client_uuid) VALUES (?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT (tenant_id, client_id) DO NOTHING",
      ).bind(tenantId, clientId, name, redirectUri, createdAt, clientUuid),
      c.env.DB.prepare(
        "INSERT INTO oidc_client_scopes (tenant_id, client_uuid, scope_id, scope_slot, enabled) " +
        "SELECT ?, ?, value, CAST(key AS INTEGER), 1 FROM json_each(?) WHERE changes() = 1",
      ).bind(tenantId, clientUuid, JSON.stringify(orderedScopeIds)),
      c.env.DB.prepare(
        "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, kind, created_at, service_id, service_name) " +
        "SELECT ?, ?, ?, ?, 'oidc_client_registered', ?, ?, ? WHERE changes() > 0",
      ).bind(crypto.randomUUID(), tenantId, userId, username, createdAt, clientUuid, name),
    ]);
    if (result.meta.changes === 0) {
      return c.json({ ok: false, error: "Client ID already exists" }, 409, NO_STORE);
    }
    return c.json({ ok: true, service: { clientId, clientUuid, name, redirectUri, createdAt, scopeIds: sortedScopeIds, scopeSlots } }, 201, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin service creation failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});

type ServicePageRow = {
  total: number;
  page: number;
  client_id: string | null;
  client_uuid: string;
  name: string;
  redirect_uri: string;
  created_at: number;
  scope_slots: string;
};

services.get("/services", async (c) => {
  const { tenantId } = c.get("session");
  const query = c.req.query();
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 10);
  const search = query.q?.trim() ?? "";
  const date = query.date ?? "";
  const dateStart = date ? Date.parse(date) : 0;

  if (
    (query.page !== undefined && !/^\d+$/.test(query.page)) ||
    (query.pageSize !== undefined && !/^\d+$/.test(query.pageSize)) ||
    !Number.isSafeInteger(page) || page < 1 ||
    !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
    (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(dateStart) ||
      new Date(dateStart).toISOString().slice(0, 10) !== date))
  ) {
    return c.json({ ok: false, error: "Invalid services query" }, 400, NO_STORE);
  }

  const filters = ["c.tenant_id = ?"];
  const bindings: (string | number)[] = [tenantId];
  if (search) {
    filters.push("(instr(lower(c.name), lower(?)) > 0 OR instr(lower(c.client_id), lower(?)) > 0 " +
      "OR instr(lower(c.redirect_uri), lower(?)) > 0)");
    bindings.push(search, search, search);
  }
  if (date) {
    filters.push("c.created_at >= ? AND c.created_at < ?");
    bindings.push(dateStart, dateStart + DAY_MS);
  }

  const where = filters.join(" AND ");
  try {
    const { results } = await c.env.DB.prepare(`
      WITH totals AS (
        SELECT COUNT(*) AS total FROM oidc_clients c WHERE ${where}
      ),
      pagination AS MATERIALIZED (
        SELECT total, min(?, max(1, CAST((total + ? - 1) / ? AS INTEGER))) AS page
        FROM totals
      ),
      page_services AS (
        SELECT c.client_id, c.client_uuid, c.name, c.redirect_uri, c.created_at
        FROM oidc_clients c WHERE ${where}
        ORDER BY c.created_at DESC, c.client_id ASC LIMIT ?
        OFFSET (SELECT (page - 1) * ? FROM pagination)
      )
      SELECT p.total, p.page, c.client_id, c.client_uuid, c.name, c.redirect_uri, c.created_at,
             (SELECT json_group_array(json_object('slot', scope_slot, 'scopeId', scope_id)) FROM (
               SELECT scope_slot, scope_id FROM oidc_client_scopes
               WHERE tenant_id = ? AND client_uuid = c.client_uuid AND enabled = 1 ORDER BY scope_slot
             )) AS scope_slots
      FROM pagination p LEFT JOIN page_services c ON 1 = 1
      ORDER BY c.created_at DESC, c.client_id ASC
    `).bind(...bindings, page, pageSize, pageSize, ...bindings, pageSize, pageSize, tenantId).all<ServicePageRow>();

    return c.json({
      ok: true,
      services: results.filter((service) => service.client_id !== null).map((service) => {
        const scopeSlots = JSON.parse(service.scope_slots) as { slot: number; scopeId: number }[];
        return {
          clientId: service.client_id,
          clientUuid: service.client_uuid,
          name: service.name,
          redirectUri: service.redirect_uri,
          createdAt: service.created_at,
          scopeIds: scopeSlots.map((scope) => scope.scopeId).sort((a, b) => a - b),
          scopeSlots,
        };
      }),
      total: results[0].total,
      page: results[0].page,
      pageSize,
    }, 200, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin services list failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});
