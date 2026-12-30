import { useEffect, useState } from 'react';
import { useSessionMe } from '../context/sessionMe';
import { tenantPathFor } from '../lib/tenantPath';

export interface ActivityEvent {
  id: string;
  kind: 'sign_in' | 'oidc_authorized' | 'oidc_client_registered' | 'oidc_client_updated'
    | 'oidc_client_disabled' | 'oidc_client_enabled' | 'passkey_recovered'
    | 'user_created' | 'user_invited' | 'user_enrolled' | 'recovery_issued' | 'recovery_cancelled'
    | 'recovery_request_dismissed'
    | 'user_suspended' | 'user_reactivated' | 'admin_granted' | 'admin_revoked' | 'tenant_contact_updated';
  createdAt: number;
  country: string | null;
  passkeyName: string | null;
  authenticatorAttachment: 'platform' | 'cross-platform' | null;
  serviceId: string | null;
  serviceName: string | null;
  actorUserId?: string;
  actorName?: string;
  subjectUserId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface ActivityPage {
  ok: true;
  events: ActivityEvent[];
  total: number;
  page: number;
  pageSize: number;
}

export const AUDIT_ACTION_LABELS: Record<ActivityEvent['kind'], string> = {
  sign_in: 'Sign in',
  oidc_authorized: 'OIDC authorized',
  oidc_client_registered: 'OIDC client registered',
  oidc_client_updated: 'App updated',
  oidc_client_disabled: 'App disabled',
  oidc_client_enabled: 'App enabled',
  passkey_recovered: 'Passkey recovered',
  user_created: 'User created',
  user_invited: 'User invited',
  user_enrolled: 'User enrolled',
  recovery_issued: 'Recovery issued',
  recovery_cancelled: 'Recovery cancelled',
  recovery_request_dismissed: 'Recovery request dismissed',
  user_suspended: 'User disabled',
  user_reactivated: 'User enabled',
  admin_granted: 'Admin role granted',
  admin_revoked: 'Admin role revoked',
  tenant_contact_updated: 'Contact details updated',
};

export function useActivityEvents(path: '/api/v1/dash/activity' | '/api/v1/admin/audit', params: URLSearchParams) {
  const { tenantSlug } = useSessionMe();
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{ key: string; data: ActivityPage | null } | null>(null);
  const url = `${tenantPathFor(tenantSlug, path)}?${params}`;
  const key = JSON.stringify([url, attempt]);
  const result = settled?.key === key ? settled : null;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(url, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Unable to load activity');
        const data = await response.json() as ActivityPage | null;
        if (data?.ok !== true || !Array.isArray(data.events)) throw new Error('Invalid activity response');
        if (!controller.signal.aborted) setSettled({ key, data });
      } catch {
        if (!controller.signal.aborted) setSettled({ key, data: null });
      }
    }
    const timer = window.setTimeout(() => void load(), 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [url, key]);

  return {
    data: result?.data ?? null,
    loading: result === null,
    error: result !== null && result.data === null,
    retry: () => setAttempt((value) => value + 1),
  };
}
