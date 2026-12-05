import { clearSessionScope } from './sessionScope';
import { tenantPathFor } from './tenantPath';

// FLAG: DEMO FOR TEST. Set to true to skip the backend logout call.
const USE_MOCK_LOGOUT = false;

const TENANT_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/i;

const ALLOWED_LOCAL_ORIGINS: readonly string[] = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://localhost:5176',
  'http://localhost:5177',
];

function sanitizeTenantSlug(raw?: string | null): string {
  const cleaned = raw?.trim().toLowerCase();
  if (!cleaned || !TENANT_SLUG_PATTERN.test(cleaned)) {
    return 'hust-soict';
  }
  return cleaned;
}

export function resolveSafePostLogoutUri(rawUri: string | null): string | null {
  if (!rawUri) return null;
  try {
    const parsed = new URL(rawUri);
    const matchedOrigin = ALLOWED_LOCAL_ORIGINS.find((origin) => origin === parsed.origin);
    if (!matchedOrigin) return null;    
    if (!parsed.pathname.startsWith('/')) return null;
    return `${matchedOrigin}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export async function performGlobalSsoLogout(tenantSlug?: string | null): Promise<void> {
  const safeSlug = sanitizeTenantSlug(tenantSlug);
  clearSessionScope();

  if (USE_MOCK_LOGOUT) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    return;
  }

  let res: Response;
  try {
    res = await fetch(tenantPathFor(safeSlug, '/api/v1/login/logout'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  } catch {
    // The server session is still alive if the request never arrived, so report it instead of
    // sending the user to the login page as if they were signed out.
    throw new Error('Could not reach the server to sign out. Please try again.');
  }

  if (!res.ok) {
    throw new Error(`Sign-out failed (HTTP ${res.status}). Please try again.`);
  }
}