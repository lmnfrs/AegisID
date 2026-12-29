import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { authRateLimit } from "../lib/ratelimit";
import { requestDetails } from "../lib/request-details";
import { requireStepUp } from "../lib/stepup";
import { errorMessage } from "../lib/webauthn-db";
import { SUPPORTED_SCOPES, scopeIdFor } from "../oidc/shared";
import type { ScopeName } from "../oidc/shared";
import { EVENT_ID } from "./accounts";

export const services = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
const DAY_MS = 86_400_000;
const NAME_ERROR = "Name must be 1–120 characters";
const REDIRECT_URI_ERROR = "Redirect URI must be a valid HTTPS URL, or an HTTP URL on localhost or loopback, without credentials, wildcards or a fragment";
const SCOPES_ERROR = "Scopes must be distinct supported names and include openid";
const PATCH_FIELDS = ["name", "redirectUri", "scopes", "status"];
const PATCH_FIELDS_ERROR = "Provide name, redirectUri, scopes or status";
const BULK_MAX = 50;
const CLIENT_UUID_MAX = 64;
// Every listed app belongs to the tenant. Binds: tenantId, idsJson, count.
const ALL_IN_TENANT =
  "(SELECT COUNT(*) FROM oidc_clients t WHERE t.tenant_id = ? AND t.client_uuid IN (SELECT value FROM json_each(?))) = ?";

type ServiceStatus = "active" | "disabled";

function isScopeName(value: unknown): value is ScopeName {
  return typeof value === "string" && SUPPORTED_SCOPES.some((name) => name === value);
}

function validName(name: string): boolean {
  return name.length >= 1 && name.length <= 120;
}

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

// Returns the requested scopes in SUPPORTED_SCOPES order, or null when they are not valid.
function orderScopes(value: unknown): ScopeName[] | null {
  if (!Array.isArray(value) || !value.every(isScopeName) || new Set(value).size !== value.length ||
    !value.includes("openid")) {
    return null;
  }
  return SUPPORTED_SCOPES.filter((name) => value.includes(name));
}

services.post("/services", bodyLimit({
  maxSize: 8192,
  onError: (c) => c.json({ ok: false, error: "Request body is too large" }, 413, NO_STORE),
}), authRateLimit, requireStepUp, async (c) => {
  const input: unknown = await c.req.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return c.json({ ok: false, error: "Expected a JSON object" }, 400, NO_STORE);
  }
  const fields = input as Record<string, unknown>;
  if (Object.keys(fields).some((key) => !["name", "clientId", "redirectUri", "scopes"].includes(key)) ||
    typeof fields.name !== "string" || typeof fields.clientId !== "string" ||
    typeof fields.redirectUri !== "string") {
    return c.json({ ok: false, error: "Provide name, clientId and redirectUri as strings" }, 400, NO_STORE);
  }
  const name = fields.name.trim();
  const clientId = fields.clientId;
  const redirectUri = fields.redirectUri.trim();
  if (!validName(name)) {
    return c.json({ ok: false, error: NAME_ERROR }, 400, NO_STORE);
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(clientId)) {
    return c.json({ ok: false, error: "Client ID must be 3–64 lowercase letters, digits, dots, underscores or hyphens, starting with a letter or digit" }, 400, NO_STORE);
  }
  if (!validRedirectUri(redirectUri)) {
    return c.json({ ok: false, error: REDIRECT_URI_ERROR }, 400, NO_STORE);
  }
  const scopes = fields.scopes === undefined ? [...SUPPORTED_SCOPES] : fields.scopes;
  const orderedScopes = orderScopes(scopes);
  if (!orderedScopes) {
    return c.json({ ok: false, error: SCOPES_ERROR }, 400, NO_STORE);
  }
  const catalogIds = orderedScopes.map(scopeIdFor);

  const createdAt = Date.now();
  const clientUuid = crypto.randomUUID();
  const { tenantId, userId, username } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  try {
    const [result] = await c.env.DB.batch([
      c.env.DB.prepare(
        "INSERT INTO oidc_clients (tenant_id, client_id, name, redirect_uri, created_at, client_uuid) VALUES (?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT (tenant_id, client_id) DO NOTHING",
      ).bind(tenantId, clientId, name, redirectUri, createdAt, clientUuid),
      c.env.DB.prepare(
        "INSERT INTO oidc_client_scopes (tenant_id, client_uuid, scope_id, scope_slot, enabled) " +
        "SELECT ?, ?, value, value, 1 FROM json_each(?) WHERE changes() = 1",
      ).bind(tenantId, clientUuid, JSON.stringify(catalogIds)),
      c.env.DB.prepare(
        "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, kind, created_at, service_id, service_name, ip_address, user_agent) " +
        "SELECT ?, ?, ?, ?, 'oidc_client_registered', ?, ?, ?, ?, ? WHERE changes() > 0",
      ).bind(crypto.randomUUID(), tenantId, userId, username, createdAt, clientUuid, name, ip, userAgent),
    ]);
    if (result.meta.changes === 0) {
      return c.json({ ok: false, error: "Client ID already exists" }, 409, NO_STORE);
    }
    return c.json({ ok: true, service: { clientId, clientUuid, name, redirectUri, createdAt, status: "active", scopes: orderedScopes } }, 201, NO_STORE);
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
  status: ServiceStatus;
  created_at: number;
  scope_names: string;
};

services.get("/services", async (c) => {
  const { tenantId } = c.get("session");
  const query = c.req.query();
  const page = Number(query.page ?? 1);
  const pageSize = Number(query.pageSize ?? 10);
  const search = query.q?.trim() ?? "";
  const date = query.date ?? "";
  const dateStart = date ? Date.parse(date) : 0;
  const status = query.status;
  const scope = query.scope;

  if (
    (query.page !== undefined && !/^\d+$/.test(query.page)) ||
    (query.pageSize !== undefined && !/^\d+$/.test(query.pageSize)) ||
    !Number.isSafeInteger(page) || page < 1 ||
    !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 ||
    (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(dateStart) ||
      new Date(dateStart).toISOString().slice(0, 10) !== date)) ||
    (status !== undefined && status !== "active" && status !== "disabled") ||
    (scope !== undefined && !isScopeName(scope))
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
  if (status !== undefined) {
    filters.push("c.status = ?");
    bindings.push(status);
  }
  if (scope !== undefined) {
    filters.push("EXISTS (SELECT 1 FROM oidc_client_scopes f WHERE f.tenant_id = c.tenant_id " +
      "AND f.client_uuid = c.client_uuid AND f.scope_id = ? AND f.enabled = 1)");
    bindings.push(scopeIdFor(scope));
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
        SELECT c.client_id, c.client_uuid, c.name, c.redirect_uri, c.status, c.created_at
        FROM oidc_clients c WHERE ${where}
        ORDER BY c.created_at DESC, c.client_id ASC LIMIT ?
        OFFSET (SELECT (page - 1) * ? FROM pagination)
      )
      SELECT p.total, p.page, c.client_id, c.client_uuid, c.name, c.redirect_uri, c.status, c.created_at,
             (SELECT json_group_array(name) FROM (
               SELECT s.name FROM oidc_client_scopes cs JOIN oidc_scopes s ON s.scope_id = cs.scope_id
               WHERE cs.tenant_id = ? AND cs.client_uuid = c.client_uuid AND cs.enabled = 1 ORDER BY s.scope_id
             )) AS scope_names
      FROM pagination p LEFT JOIN page_services c ON 1 = 1
      ORDER BY c.created_at DESC, c.client_id ASC
    `).bind(...bindings, page, pageSize, pageSize, ...bindings, pageSize, pageSize, tenantId).all<ServicePageRow>();

    return c.json({
      ok: true,
      services: results.filter((service) => service.client_id !== null).map((service) => {
        return {
          clientId: service.client_id,
          clientUuid: service.client_uuid,
          name: service.name,
          redirectUri: service.redirect_uri,
          createdAt: service.created_at,
          status: service.status,
          scopes: JSON.parse(service.scope_names) as ScopeName[],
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

function parseClientUuids(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > BULK_MAX) return null;
  const ids = value.filter(
    (id): id is string => typeof id === "string" && id.length >= 1 && id.length <= CLIENT_UUID_MAX,
  );
  return ids.length === value.length && new Set(ids).size === ids.length ? ids : null;
}

services.post("/services/status", bodyLimit({
  maxSize: 8192,
  onError: (c) => c.json({ ok: false, error: "Request body is too large" }, 413, NO_STORE),
}), authRateLimit, requireStepUp, async (c) => {
  const input: unknown = await c.req.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return c.json({ ok: false, error: "Expected a JSON object" }, 400, NO_STORE);
  }
  const fields = input as Record<string, unknown>;
  if (Object.keys(fields).some((key) => key !== "clientUuids" && key !== "status")) {
    return c.json({ ok: false, error: "Provide only clientUuids and status" }, 400, NO_STORE);
  }
  const ids = parseClientUuids(fields.clientUuids);
  if (!ids) return c.json({ ok: false, error: "Provide 1-50 distinct app IDs" }, 400, NO_STORE);
  const status = fields.status;
  if (status !== "active" && status !== "disabled") {
    return c.json({ ok: false, error: "Status must be active or disabled" }, 400, NO_STORE);
  }

  const { tenantId, userId, username } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  const db = c.env.DB;
  const idsJson = JSON.stringify(ids);
  const gate = [tenantId, idsJson, ids.length];
  const kind = status === "disabled" ? "oidc_client_disabled" : "oidc_client_enabled";
  // The batch is one transaction. The statements run in order, so the status comparisons before the
  // UPDATE see the status from before the batch. An unknown ID makes every write match nothing.
  const statements: D1PreparedStatement[] = [
    db.prepare(
      "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, kind, created_at, service_id, service_name, ip_address, user_agent) " +
      `SELECT ${EVENT_ID}, c.tenant_id, ?, ?, ?, ?, c.client_uuid, c.name, ?, ? FROM oidc_clients c ` +
      `WHERE c.tenant_id = ? AND c.client_uuid IN (SELECT value FROM json_each(?)) AND c.status != ? AND ${ALL_IN_TENANT}`,
    ).bind(userId, username, kind, Date.now(), ip, userAgent, tenantId, idsJson, status, ...gate),
  ];
  if (status === "disabled") {
    statements.push(db.prepare(
      "DELETE FROM auth_codes WHERE tenant_id = ? AND client_id IN (" +
      "SELECT c.client_id FROM oidc_clients c WHERE c.tenant_id = ? AND c.status = 'active' " +
      `AND c.client_uuid IN (SELECT value FROM json_each(?))) AND ${ALL_IN_TENANT}`,
    ).bind(tenantId, tenantId, idsJson, ...gate));
  }
  statements.push(
    db.prepare(
      "UPDATE oidc_clients SET status = ? WHERE tenant_id = ? AND status != ? " +
      `AND client_uuid IN (SELECT value FROM json_each(?)) AND ${ALL_IN_TENANT}`,
    ).bind(status, tenantId, status, idsJson, ...gate),
    db.prepare(`SELECT ${ALL_IN_TENANT} AS known`).bind(...gate),
  );

  try {
    const results = await db.batch<{ known: number }>(statements);
    if (!results[results.length - 1].results[0].known) {
      return c.json({ ok: false, error: "Unknown app" }, 404, NO_STORE);
    }
    return c.json({ ok: true, changed: results[results.length - 2].meta.changes }, 200, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin service status change failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});

type AppRow = {
  client_id: string;
  name: string;
  redirect_uri: string;
  status: ServiceStatus;
  created_at: number;
  scope_ids: string;
};

// The app still has the state that was read. Binds: tenantId, clientUuid, name, redirectUri, status, scopeIds.
const UNCHANGED =
  "EXISTS (SELECT 1 FROM oidc_clients c WHERE c.tenant_id = ? AND c.client_uuid = ? AND c.name = ? AND c.redirect_uri = ? " +
  "AND c.status = ? AND (SELECT json_group_array(scope_id) FROM (SELECT scope_id FROM oidc_client_scopes " +
  "WHERE tenant_id = c.tenant_id AND client_uuid = c.client_uuid AND enabled = 1 ORDER BY scope_id)) = ?)";
// The first event exists only if the app still matched what was read. Binds: tenantId, eventId.
const MARKER = "EXISTS (SELECT 1 FROM activity_events WHERE tenant_id = ? AND id = ?)";

services.patch("/services/:clientUuid", bodyLimit({
  maxSize: 8192,
  onError: (c) => c.json({ ok: false, error: "Request body is too large" }, 413, NO_STORE),
}), authRateLimit, requireStepUp, async (c) => {
  const input: unknown = await c.req.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return c.json({ ok: false, error: "Expected a JSON object" }, 400, NO_STORE);
  }
  const fields = input as Record<string, unknown>;
  const keys = Object.keys(fields);
  if (keys.length === 0 || keys.some((key) => !PATCH_FIELDS.includes(key)) ||
    (fields.name !== undefined && typeof fields.name !== "string") ||
    (fields.redirectUri !== undefined && typeof fields.redirectUri !== "string")) {
    return c.json({ ok: false, error: PATCH_FIELDS_ERROR }, 400, NO_STORE);
  }
  const name = typeof fields.name === "string" ? fields.name.trim() : undefined;
  if (name !== undefined && !validName(name)) {
    return c.json({ ok: false, error: NAME_ERROR }, 400, NO_STORE);
  }
  const redirectUri = typeof fields.redirectUri === "string" ? fields.redirectUri.trim() : undefined;
  if (redirectUri !== undefined && !validRedirectUri(redirectUri)) {
    return c.json({ ok: false, error: REDIRECT_URI_ERROR }, 400, NO_STORE);
  }
  const scopes = fields.scopes === undefined ? undefined : orderScopes(fields.scopes);
  if (fields.scopes !== undefined && !scopes) {
    return c.json({ ok: false, error: SCOPES_ERROR }, 400, NO_STORE);
  }
  if (fields.status !== undefined && fields.status !== "active" && fields.status !== "disabled") {
    return c.json({ ok: false, error: "Status must be active or disabled" }, 400, NO_STORE);
  }
  const status = fields.status as ServiceStatus | undefined;

  const { tenantId, userId, username } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  const clientUuid = c.req.param("clientUuid");
  const db = c.env.DB;
  try {
    const app = await db.prepare(
      "SELECT client_id, name, redirect_uri, status, created_at, " +
      "(SELECT json_group_array(scope_id) FROM (SELECT scope_id FROM oidc_client_scopes " +
      "WHERE tenant_id = c.tenant_id AND client_uuid = c.client_uuid AND enabled = 1 ORDER BY scope_id)) AS scope_ids " +
      "FROM oidc_clients c WHERE c.tenant_id = ? AND c.client_uuid = ?",
    ).bind(tenantId, clientUuid).first<AppRow>();
    if (!app) return c.json({ ok: false, error: "Unknown app" }, 404, NO_STORE);

    const currentIds = JSON.parse(app.scope_ids) as number[];
    const newName = name ?? app.name;
    const newRedirectUri = redirectUri ?? app.redirect_uri;
    const newStatus = status ?? app.status;
    const newScopes = scopes ?? SUPPORTED_SCOPES.filter((scope) => currentIds.includes(scopeIdFor(scope)));
    // Scope IDs are compared sorted, the same order as the scope_ids read from the database.
    const newIds = scopes ? scopes.map(scopeIdFor) : currentIds;
    const newScopeIds = JSON.stringify([...newIds].sort((a, b) => a - b));

    const nameChanged = newName !== app.name;
    const redirectChanged = newRedirectUri !== app.redirect_uri;
    const scopesChanged = !!scopes && newScopeIds !== app.scope_ids;
    const statusChanged = newStatus !== app.status;
    const service = {
      clientId: app.client_id,
      clientUuid,
      name: newName,
      redirectUri: newRedirectUri,
      createdAt: app.created_at,
      status: newStatus,
      scopes: newScopes,
    };
    if (!nameChanged && !redirectChanged && !scopesChanged && !statusChanged) {
      return c.json({ ok: true, changed: false, service }, 200, NO_STORE);
    }

    const kinds: string[] = [];
    if (nameChanged || redirectChanged || scopesChanged) kinds.push("oidc_client_updated");
    if (statusChanged) kinds.push(newStatus === "disabled" ? "oidc_client_disabled" : "oidc_client_enabled");
    const eventIds = kinds.map(() => crypto.randomUUID());
    const now = Date.now();
    const insertEvent = "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, kind, created_at, service_id, service_name, ip_address, user_agent) " +
      "SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ";

    // The statements run in order. The first event is guarded by the state that was read. Later
    // statements check only the marker, because the scope writes change the state the guard checks.
    const statements: D1PreparedStatement[] = [
      db.prepare(insertEvent + UNCHANGED).bind(
        eventIds[0], tenantId, userId, username, kinds[0], now, clientUuid, newName, ip, userAgent,
        tenantId, clientUuid, app.name, app.redirect_uri, app.status, app.scope_ids,
      ),
    ];
    if (kinds.length > 1) {
      statements.push(db.prepare(insertEvent + MARKER).bind(
        eventIds[1], tenantId, userId, username, kinds[1], now, clientUuid, newName, ip, userAgent, tenantId, eventIds[0],
      ));
    }
    if (redirectChanged || (statusChanged && newStatus === "disabled")) {
      statements.push(db.prepare(`DELETE FROM auth_codes WHERE tenant_id = ? AND client_id = ? AND ${MARKER}`)
        .bind(tenantId, app.client_id, tenantId, eventIds[0]));
    }
    if (scopesChanged) {
      statements.push(db.prepare(
        "UPDATE oidc_client_scopes SET enabled = (scope_id IN (SELECT value FROM json_each(?))) " +
        `WHERE tenant_id = ? AND client_uuid = ? AND ${MARKER}`,
      ).bind(JSON.stringify(newIds), tenantId, clientUuid, tenantId, eventIds[0]));
      // The slot comes from the next free number, never from the scope ID.
      for (const scopeId of newIds) {
        statements.push(db.prepare(
          "INSERT INTO oidc_client_scopes (tenant_id, client_uuid, scope_id, scope_slot, enabled) " +
          "SELECT ?, ?, ?, (SELECT MAX(scope_slot) + 1 FROM oidc_client_scopes WHERE tenant_id = ? AND client_uuid = ?), 1 " +
          `WHERE ${MARKER} AND NOT EXISTS (SELECT 1 FROM oidc_client_scopes ` +
          "WHERE tenant_id = ? AND client_uuid = ? AND scope_id = ?)",
        ).bind(
          tenantId, clientUuid, scopeId, tenantId, clientUuid,
          tenantId, eventIds[0], tenantId, clientUuid, scopeId,
        ));
      }
    }
    statements.push(db.prepare(
      `UPDATE oidc_clients SET name = ?, redirect_uri = ?, status = ? WHERE tenant_id = ? AND client_uuid = ? AND ${MARKER}`,
    ).bind(newName, newRedirectUri, newStatus, tenantId, clientUuid, tenantId, eventIds[0]));

    const [first] = await db.batch(statements);
    if (first.meta.changes === 0) {
      return c.json({ ok: false, error: "This app was just changed. Reload and try again." }, 409, NO_STORE);
    }
    return c.json({ ok: true, changed: true, service }, 200, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin service update failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});
