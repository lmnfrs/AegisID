import type { Context } from "hono";
import { expectedOrigin } from "../lib/origin";

export const MAX_TEXT_LENGTH = 512;

const SCOPE_CATALOG = [
  { id: 0, name: "openid" },
  { id: 1, name: "profile" },
  { id: 2, name: "email" },
] as const;

export type ScopeName = (typeof SCOPE_CATALOG)[number]["name"];

export const SUPPORTED_SCOPES: readonly ScopeName[] = SCOPE_CATALOG.map((scope) => scope.name);

export function scopeIdFor(name: ScopeName): number {
  const scope = SCOPE_CATALOG.find((entry) => entry.name === name);
  if (!scope) throw new Error(`Unknown OIDC scope: ${name}`);
  return scope.id;
}

// RFC 6749 scope-token characters, one or more tokens separated by a single space.
const SCOPE_LIST_PATTERN = /^[\x21\x23-\x5B\x5D-\x7E]+(?: [\x21\x23-\x5B\x5D-\x7E]+)*$/;

export function parseScopeNames(value: string | null | undefined): ScopeName[] | null {
  if (typeof value !== "string" || value.length > MAX_TEXT_LENGTH || !SCOPE_LIST_PATTERN.test(value)) return null;
  const requested = value.split(" ");
  return SUPPORTED_SCOPES.filter((name) => requested.includes(name));
}

export async function findOidcClient(
  db: D1Database, tenantId: string, clientId: string, key: "client_id" | "client_uuid" = "client_id",
) {
  // Disabled apps are treated as unknown.
  const client = await db.prepare(
    "SELECT c.client_uuid, c.redirect_uri, " +
      "(SELECT json_group_array(name) FROM (" +
      "SELECT s.name FROM oidc_client_scopes cs JOIN oidc_scopes s ON s.scope_id = cs.scope_id " +
      "WHERE cs.tenant_id = c.tenant_id AND cs.client_uuid = c.client_uuid AND cs.enabled = 1 " +
      "ORDER BY s.scope_id)) AS scope_names " +
      `FROM oidc_clients c WHERE c.tenant_id = ? AND c.${key === "client_uuid" ? "client_uuid" : "client_id"} = ? AND c.status = 'active'`,
  ).bind(tenantId, clientId).first<{ client_uuid: string; redirect_uri: string; scope_names: string }>();
  if (!client) return null;
  const enabledNames: string[] = JSON.parse(client.scope_names);
  const scopes = SUPPORTED_SCOPES.filter((name) => enabledNames.includes(name));
  return { clientUuid: client.client_uuid, redirectUri: client.redirect_uri, scopes };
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
