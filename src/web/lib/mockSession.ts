import type { MockUser } from './mockOidcData';
import { clearSessionScope, getSessionScope, setSessionScope } from './sessionScope';

// TEMP MOCK SSO SESSION: replace with backend HttpOnly cookie session once auth APIs merge.
const SSO_SESSION_STORAGE_KEY = 'aegis_mock_sso_session_v1';
const PENDING_AUTHORIZE_URL_KEY = 'aegis_pending_authorize_url_v1';
const RECOVERY_LOCK_STORAGE_KEY = 'aegis_mock_recovery_lock_v1';

export interface MockSsoSession {
  userId: string;
  name: string;
  email: string;
  tenantSlug: string;
  role: 'ADMIN' | 'USER';
  consentedClients: string[];
  silentSsoEnabled: boolean;
  createdAt: number;
}

export function readMockSsoSession(): MockSsoSession | null {
  try {
    const raw = window.localStorage.getItem(SSO_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MockSsoSession>;
    if (!parsed.userId || !parsed.email || !parsed.tenantSlug) return null;
    return {
      userId: parsed.userId,
      name: parsed.name ?? parsed.email,
      email: parsed.email,
      tenantSlug: parsed.tenantSlug,
      role: parsed.role === 'ADMIN' ? 'ADMIN' : 'USER',
      consentedClients: Array.isArray(parsed.consentedClients) ? parsed.consentedClients : [],
      silentSsoEnabled: parsed.silentSsoEnabled ?? true,
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveMockSsoSession(user: MockUser): MockSsoSession {
  const session: MockSsoSession = {
    userId: user.id,
    name: user.name,
    email: user.email,
    tenantSlug: user.tenantSlug,
    role: user.role,
    consentedClients: [],
    silentSsoEnabled: true,
    createdAt: Date.now(),
  };
  window.localStorage.setItem(SSO_SESSION_STORAGE_KEY, JSON.stringify(session));
  window.localStorage.removeItem(RECOVERY_LOCK_STORAGE_KEY);
  setSessionScope('SSO');
  return session;
}

export function recordClientConsent(
  clientId: string,
  silentSsoEnabled: boolean,
): MockSsoSession | null {
  const current = readMockSsoSession();
  if (!current) return null;
  const consentedClients = current.consentedClients.includes(clientId)
    ? current.consentedClients
    : [...current.consentedClients, clientId];
  const updated: MockSsoSession = {
    ...current,
    consentedClients,
    silentSsoEnabled,
  };
  window.localStorage.setItem(SSO_SESSION_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

export function clearMockSsoSession(): void {
  window.localStorage.removeItem(SSO_SESSION_STORAGE_KEY);
  window.localStorage.removeItem(RECOVERY_LOCK_STORAGE_KEY);
  clearSessionScope();
}

export function savePendingAuthorizeUrl(url: string): void {
  window.sessionStorage.setItem(PENDING_AUTHORIZE_URL_KEY, url);
}

export function takePendingAuthorizeUrl(): string | null {
  const value = window.sessionStorage.getItem(PENDING_AUTHORIZE_URL_KEY);
  if (value) {
    window.sessionStorage.removeItem(PENDING_AUTHORIZE_URL_KEY);
  }
  return value;
}

export function isRecoverySessionActive(): boolean {
  return (
    getSessionScope() === 'RECOVERY' ||
    window.localStorage.getItem(RECOVERY_LOCK_STORAGE_KEY) === 'true'
  );
}

export function setRecoverySessionLock(active: boolean): void {
  if (active) {
    window.localStorage.setItem(RECOVERY_LOCK_STORAGE_KEY, 'true');
    setSessionScope('RECOVERY');
  } else {
    window.localStorage.removeItem(RECOVERY_LOCK_STORAGE_KEY);
    setSessionScope('SSO');
  }
}