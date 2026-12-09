import { Hono } from "hono";
import { errorMessage } from "../lib/webauthn-db";

export const services = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
const DAY_MS = 86_400_000;

type ServicePageRow = {
  total: number;
  page: number;
  client_id: string | null;
  name: string;
  redirect_uri: string;
  created_at: number;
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
        SELECT c.client_id, c.name, c.redirect_uri, c.created_at
        FROM oidc_clients c WHERE ${where}
        ORDER BY c.created_at DESC, c.client_id ASC LIMIT ?
        OFFSET (SELECT (page - 1) * ? FROM pagination)
      )
      SELECT p.total, p.page, c.client_id, c.name, c.redirect_uri, c.created_at
      FROM pagination p LEFT JOIN page_services c ON 1 = 1
      ORDER BY c.created_at DESC, c.client_id ASC
    `).bind(...bindings, page, pageSize, pageSize, ...bindings, pageSize, pageSize).all<ServicePageRow>();

    return c.json({
      ok: true,
      services: results.filter((service) => service.client_id !== null).map((service) => ({
        clientId: service.client_id,
        name: service.name,
        redirectUri: service.redirect_uri,
        createdAt: service.created_at,
      })),
      total: results[0].total,
      page: results[0].page,
      pageSize,
    }, 200, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin services list failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});
