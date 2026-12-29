// Tenants this browser has signed in to. Sessions and accounts are per tenant, so the server
// cannot list the others; the list lives in localStorage. Every storage access is guarded so
// blocked or corrupt storage never throws.

export type KnownTenant = { slug: string; name: string };

const STORAGE_KEY = 'aegisid-tenants';
const MAX_TENANTS = 20;
const MAX_NAME_LENGTH = 200;
// Same rule as the Worker's validSlug.
const SLUG_PATTERN = /^[a-z0-9-]{1,63}$/;

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isValidSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && SLUG_PATTERN.test(slug);
}

function isValidName(name: unknown): name is string {
  return typeof name === 'string' && name.trim().length > 0 && name.length <= MAX_NAME_LENGTH;
}

function sanitize(value: unknown): KnownTenant[] {
  if (!Array.isArray(value)) return [];
  const result: KnownTenant[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { slug, name } = entry as Record<string, unknown>;
    if (!isValidSlug(slug) || !isValidName(name) || seen.has(slug)) continue;
    seen.add(slug);
    result.push({ slug, name });
    if (result.length >= MAX_TENANTS) break;
  }
  return result;
}

function writeTenants(tenants: KnownTenant[]): void {
  try {
    getStorage()?.setItem(STORAGE_KEY, JSON.stringify(tenants));
  } catch {
    // Storage is full or blocked; the in-memory list still applies for this view.
  }
}

export function readKnownTenants(): KnownTenant[] {
  try {
    const raw = getStorage()?.getItem(STORAGE_KEY);
    if (raw === null || raw === undefined) return [];
    return sanitize(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function rememberTenant(tenant: KnownTenant): KnownTenant[] {
  const current = readKnownTenants();
  const name = tenant.name.slice(0, MAX_NAME_LENGTH);
  if (!isValidSlug(tenant.slug) || !isValidName(name)) return current;
  const entry: KnownTenant = { slug: tenant.slug, name };
  const next = [entry, ...current.filter((t) => t.slug !== entry.slug)].slice(0, MAX_TENANTS);
  writeTenants(next);
  return next;
}

export function forgetTenant(slug: string): KnownTenant[] {
  const next = readKnownTenants().filter((t) => t.slug !== slug);
  writeTenants(next);
  return next;
}
