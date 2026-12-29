import { clearSessionScope } from './sessionScope';
import { tenantPathFor } from './tenantPath';

const TENANT_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;

function sanitizeTenantSlug(raw?: string | null): string | null {
  const cleaned = raw?.trim().toLowerCase();
  if (!cleaned || !TENANT_SLUG_PATTERN.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export async function performGlobalSsoLogout(tenantSlug?: string | null): Promise<void> {
  const safeSlug = sanitizeTenantSlug(tenantSlug);
  if (!safeSlug) {
    throw new Error('Sign-out needs a tenant. Open your organization\'s portal and try again.');
  }
  clearSessionScope();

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