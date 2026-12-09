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

function scopeReadBit(scopeId: number): bigint {
  return 1n << (BigInt(scopeId) * 2n);
}

export const OPENID_SCOPE_BIT = scopeReadBit(0);
export const PROFILE_SCOPE_BIT = scopeReadBit(1);
export const EMAIL_SCOPE_BIT = scopeReadBit(2);

const SUPPORTED_READ_MASK = SUPPORTED_SCOPE_IDS.reduce((mask, id) => mask | scopeReadBit(id), 0n);
const SCOPE_MASK_PATTERN = /^(?:0|[1-9a-f][0-9a-f]{0,31})$/;

export function parseOidcScopeMask(value: string | null | undefined): bigint | null {
  if (typeof value !== "string" || !SCOPE_MASK_PATTERN.test(value)) return null;
  const mask = BigInt(`0x${value}`);
  return (mask & ~SUPPORTED_READ_MASK) === 0n ? mask : null;
}

// Older authorization codes and access tokens carry names until their original expiry.
export function readStoredOidcScopeMask(value: string | undefined): bigint | null {
  const mask = parseOidcScopeMask(value);
  if (mask !== null || value === undefined) return mask;

  let legacyMask = 0n;
  for (const name of value.split(" ")) {
    const scope = SCOPE_CATALOG.find((entry) => entry.name === name);
    if (!scope) return null;
    legacyMask |= scopeReadBit(scope.id);
  }
  return legacyMask;
}

export async function findOidcClient(db: D1Database, tenantId: string, clientId: string) {
  const client = await db.prepare(
    "SELECT c.redirect_uri, (SELECT json_group_array(cs.scope_id) FROM oidc_client_scopes cs " +
      "WHERE cs.tenant_id = c.tenant_id AND cs.client_uuid = c.client_uuid) AS scope_ids " +
      "FROM oidc_clients c WHERE c.tenant_id = ? AND c.client_id = ?",
  ).bind(tenantId, clientId).first<{ redirect_uri: string; scope_ids: string }>();
  if (!client) return null;
  const scopeIds = JSON.parse(client.scope_ids) as number[];
  const scopeMask = SUPPORTED_SCOPE_IDS.reduce((mask, id) => (
    scopeIds.includes(id) ? mask | scopeReadBit(id) : mask
  ), 0n);
  return { redirectUri: client.redirect_uri, scopeMask };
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
