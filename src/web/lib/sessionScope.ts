export type SessionScope = 'SSO' | 'RECOVERY';

const SESSION_SCOPE_KEY = 'aegis_session_scope';

export function getSessionScope(): SessionScope {
  if (typeof window === 'undefined') return 'SSO';
  const raw = window.sessionStorage.getItem(SESSION_SCOPE_KEY);
  return raw === 'RECOVERY' ? 'RECOVERY' : 'SSO';
}

export function setSessionScope(scope: SessionScope): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(SESSION_SCOPE_KEY, scope);
}

export function clearSessionScope(): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(SESSION_SCOPE_KEY);
}