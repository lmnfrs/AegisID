// MOCK DATA: activity and the admin audit actor are fixtures. Tenant identity comes from the session.
import { createContext, useContext } from 'react';
import { useSessionMe } from '../sessionMe';
import type { ReactNode } from 'react';

export type AccountStatus = 'ACTIVE' | 'PENDING_ENROLLMENT';

export interface ActivityItem {
  id: string;
  title: string;
  device: string;
  location: string;
  timestamp: string;
  isoDate: string; // YYYY-MM-DD
  category: 'SIGN_IN' | 'PASSKEY' | 'TOTP';
  status: 'SUCCESS' | 'FAIL';
}

export interface TenantData {
  id: string;
  slug: string;
  name: string;
  activities: ActivityItem[];
}

export interface PortalUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  status: AccountStatus;
}

interface PortalContextValue {
  user: PortalUser;
  currentTenant: TenantData;
}

const INITIAL_USER: PortalUser = {
  id: 'usr_hust_01',
  username: 'admin.soict',
  displayName: 'Admin SoICT',
  email: 'admin@soict.hust.local',
  status: 'ACTIVE',
};

const ACTIVITY_BY_TENANT: Record<string, ActivityItem[]> = {
  'hust-soict': [
    {
      id: 'act_hust_1',
      title: 'Signed in · Passkey (HUST SIS Portal)',
      device: 'Edge on Windows',
      location: 'Hanoi, Vietnam',
      timestamp: '17:07 04/12/2026',
      isoDate: '2026-12-04',
      category: 'SIGN_IN',
      status: 'SUCCESS',
    },
    {
      id: 'act_hust_2',
      title: 'Signed in · SSO (HUST LMS Hub)',
      device: 'Edge on Windows',
      location: 'Hanoi, Vietnam',
      timestamp: '17:09 04/12/2026',
      isoDate: '2026-12-04',
      category: 'SIGN_IN',
      status: 'SUCCESS',
    },
    {
      id: 'act_hust_3',
      title: 'Passkey bound · My iPhone',
      device: 'Safari on iPhone',
      location: 'Hanoi, Vietnam',
      timestamp: '09:30 15/10/2026',
      isoDate: '2026-10-15',
      category: 'PASSKEY',
      status: 'SUCCESS',
    },
    {
      id: 'act_hust_4',
      title: 'TOTP configured · Google Authenticator',
      device: 'Safari on iPhone',
      location: 'Hanoi, Vietnam',
      timestamp: '10:05 12/10/2026',
      isoDate: '2026-10-12',
      category: 'TOTP',
      status: 'SUCCESS',
    },
  ],
  'novacorp': [
    {
      id: 'act_nova_1',
      title: 'Signed in · Passkey (NovaCorp HR)',
      device: 'Safari on macOS',
      location: 'Hanoi, Vietnam',
      timestamp: '16:12 04/12/2026',
      isoDate: '2026-12-04',
      category: 'SIGN_IN',
      status: 'SUCCESS',
    },
    {
      id: 'act_nova_2',
      title: 'Signed in · Passkey',
      device: 'Chrome on Windows',
      location: 'Approx. location',
      timestamp: '08:40 02/12/2026',
      isoDate: '2026-12-02',
      category: 'SIGN_IN',
      status: 'FAIL',
    },
  ],
  'soict-alumni': [
    {
      id: 'act_alumni_1',
      title: 'Signed in · Passkey',
      device: 'Safari on iPhone',
      location: 'Hanoi, Vietnam',
      timestamp: '19:30 01/11/2026',
      isoDate: '2026-11-01',
      category: 'SIGN_IN',
      status: 'SUCCESS',
    },
    {
      id: 'act_alumni_2',
      title: 'Signed in · Passkey',
      device: 'Chrome on Windows',
      location: 'Approx. location',
      timestamp: '13:23 28/10/2026',
      isoDate: '2026-10-28',
      category: 'SIGN_IN',
      status: 'FAIL',
    },
  ],
};
const EMPTY_ACTIVITY: ActivityItem[] = [];

const PortalContext = createContext<PortalContextValue | null>(null);

export function PortalProvider({ children }: { children: ReactNode }) {
  const me = useSessionMe();
  const currentTenant: TenantData = {
    id: me.tenantId,
    slug: me.tenantSlug,
    name: me.tenantName,
    activities: Object.hasOwn(ACTIVITY_BY_TENANT, me.tenantSlug)
      ? ACTIVITY_BY_TENANT[me.tenantSlug]
      : EMPTY_ACTIVITY,
  };

  return (
    <PortalContext.Provider
      key={JSON.stringify([me.tenantSlug, me.tenantId, me.userId])}
      value={{ user: INITIAL_USER, currentTenant }}
    >
      {children}
    </PortalContext.Provider>
  );
}

export function usePortal(): PortalContextValue {
  const ctx = useContext(PortalContext);
  if (!ctx) {
    throw new Error('usePortal must be used within a <PortalProvider>');
  }
  return ctx;
}
