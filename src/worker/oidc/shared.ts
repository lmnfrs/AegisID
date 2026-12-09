import type { Context } from "hono";
import { expectedOrigin } from "../lib/origin";

export const MAX_TEXT_LENGTH = 512;

export const PROFILE_SCOPE_ID = 1;
export const EMAIL_SCOPE_ID = 2;

const SCOPE_CATALOG = [
  { id: 0, name: "openid" },
  { id: PROFILE_SCOPE_ID, name: "profile" },
  { id: EMAIL_SCOPE_ID, name: "email" },
] as const;

export const SUPPORTED_SCOPES: readonly string[] = SCOPE_CATALOG.map((scope) => scope.name);
export const SUPPORTED_SCOPE_IDS: readonly number[] = SCOPE_CATALOG.map((scope) => scope.id);

function scopeReadBit(slot: number): bigint {
  return 1n << (BigInt(slot) * 2n);
}

export const OPENID_SCOPE_BIT = 1n;

// The low bit of each of the 64 two-bit slots is its read bit.
const SUPPORTED_READ_MASK = ((1n << 128n) - 1n) / 3n;
const SCOPE_MASK_PATTERN = /^(?:0|[1-9a-f][0-9a-f]{0,31})$/;

type ScopeSlot = { slot: number; scopeId: number };

export function scopeBitForId(scopeSlots: readonly ScopeSlot[], scopeId: number): bigint {
  const assignment = scopeSlots.find((entry) => entry.scopeId === scopeId);
  return assignment ? scopeReadBit(assignment.slot) : 0n;
}

export function scopeSlotsMask(scopeSlots: readonly ScopeSlot[]): bigint {
  return scopeSlots.reduce((mask, { slot }) => mask | scopeReadBit(slot), 0n);
}

export function parseOidcScopeMask(value: string | null | undefined): bigint | null {
  if (typeof value !== "string" || !SCOPE_MASK_PATTERN.test(value)) return null;
  const mask = BigInt(`0x${value}`);
  return (mask & ~SUPPORTED_READ_MASK) === 0n ? mask : null;
}

// Older authorization codes and access tokens carry names until their original expiry.
export function readStoredOidcScopeMask(value: string | undefined, scopeSlots: readonly ScopeSlot[]): bigint | null {
  const mask = parseOidcScopeMask(value);
  if (mask !== null || value === undefined) return mask;

  let legacyMask = 0n;
  for (const name of value.split(" ")) {
    const scope = SCOPE_CATALOG.find((entry) => entry.name === name);
    if (!scope) return null;
    const bit = scopeBitForId(scopeSlots, scope.id);
    if (bit === 0n) return null;
    legacyMask |= bit;
  }
  return legacyMask;
}

export async function findOidcClient(
  db: D1Database, tenantId: string, clientId: string, key: "client_id" | "client_uuid" = "client_id",
) {
  const client = await db.prepare(
    "SELECT c.client_uuid, c.redirect_uri, " +
      "(SELECT json_group_array(json_object('slot', cs.scope_slot, 'scopeId', cs.scope_id)) " +
      "FROM oidc_client_scopes cs WHERE cs.tenant_id = c.tenant_id " +
      "AND cs.client_uuid = c.client_uuid AND cs.enabled = 1) AS scope_slots " +
      `FROM oidc_clients c WHERE c.tenant_id = ? AND c.${key === "client_uuid" ? "client_uuid" : "client_id"} = ?`,
  ).bind(tenantId, clientId).first<{ client_uuid: string; redirect_uri: string; scope_slots: string }>();
  if (!client) return null;
  const scopeSlots = (JSON.parse(client.scope_slots) as ScopeSlot[]).filter((entry) => (
    SUPPORTED_SCOPE_IDS.includes(entry.scopeId) && Number.isInteger(entry.slot) && entry.slot >= 0 && entry.slot < 64
  ));
  return { clientUuid: client.client_uuid, redirectUri: client.redirect_uri, scopeMask: scopeSlotsMask(scopeSlots), scopeSlots };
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
