import type { Context } from "hono";
import { expectedOrigin } from "../lib/origin";

export const MAX_TEXT_LENGTH = 512;

const SCOPE_CATALOG = [
  { id: 0, name: "openid" },
  { id: 1, name: "profile" },
  { id: 2, name: "email" },
] as const;

export const SUPPORTED_SCOPES: readonly string[] = SCOPE_CATALOG.map((scope) => scope.name);
export const SUPPORTED_SCOPE_IDS: readonly number[] = SCOPE_CATALOG.map((scope) => scope.id);

export async function findOidcClient(db: D1Database, tenantId: string, clientId: string) {
  const client = await db.prepare(
    "SELECT c.redirect_uri, (SELECT json_group_array(s.name) FROM oidc_client_scopes cs " +
      "JOIN oidc_scopes s ON s.scope_id = cs.scope_id " +
      "WHERE cs.tenant_id = c.tenant_id AND cs.client_uuid = c.client_uuid) AS scopes " +
      "FROM oidc_clients c WHERE c.tenant_id = ? AND c.client_id = ?",
  ).bind(tenantId, clientId).first<{ redirect_uri: string; scopes: string }>();
  if (!client) return null;
  return { redirectUri: client.redirect_uri, scopes: JSON.parse(client.scopes) as string[] };
}

// undefined = absent, null = repeated (invalid), string = the single value.
export function singleParam(params: URLSearchParams, name: string): string | null | undefined {
  const values = params.getAll(name);
  if (values.length > 1) return null;
  return values[0];
}

export function issuerFor(c: Context<{ Bindings: Env }>, slug: string): string {
  return `${expectedOrigin(c.env.RP_ORIGIN, c.req.url)}/t/${slug}`;
}
