import { clearMockSsoSession } from './mockSession';
import { clearSessionScope } from './sessionScope';

// FLAG: DEMO FOR TEST. Change to false to enable real logout flow with backend.
const USE_MOCK_LOGOUT = true;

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
  clearMockSsoSession();
  clearSessionScope();

  if (USE_MOCK_LOGOUT) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    return;
  }

  // TODO: Implement the actual logout flow with the backend.
  await fetch(`/t/${encodeURIComponent(safeSlug)}/api/v1/auth/logout`, {
    method: 'POST',
    credentials: 'same-origin',
  });
}