// MOCK DATA: this store is seeded with fake tenants, users and activity, and its roles are not
// checked by the server. Do not use it as an authorization source. Replace it with API-backed state.
import { createContext, useContext, useMemo, useState } from 'react';
import { useSessionMe } from '../sessionMe';
import type { ReactNode } from 'react';

export type AccountStatus = 'ACTIVE' | 'PENDING_ENROLLMENT';
export type TenantRole = 'USER' | 'ADMIN';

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
  description: string;
  status: 'Active' | 'Suspended';
  role: TenantRole;
  totp: {
    appName: string;
    connectedAt: string;
  };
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
  tenants: TenantData[];
  currentTenant: TenantData;
  switchTenant: (tenantId: string) => void;
  resetTotpTimestamp: () => void;
}

const INITIAL_USER: PortalUser = {
  id: 'usr_hust_01',
  username: 'admin.soict',
  displayName: 'Admin SoICT',
  email: 'admin@soict.hust.local',
  status: 'ACTIVE',
};

const INITIAL_TENANTS: TenantData[] = [
  {
    id: 'TE01Y2026',
    slug: 'hust-soict',
    name: 'HUST - SoICT',
    description: 'School of Information & Communication Technology — SIS & LMS SSO Hub',
    status: 'Active',
    role: 'ADMIN',
    totp: {
      appName: 'Google Authenticator',
      connectedAt: '10:05 October 12',
    },
    activities: [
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
  },
  {
    id: 'TE02Y2026',
    slug: 'novacorp',
    name: 'NovaCorp Enterprise',
    description: 'Independent Enterprise Tenant — HR Workspace & Internal Wiki',
    status: 'Active',
    role: 'ADMIN',
    totp: {
      appName: 'Microsoft Authenticator',
      connectedAt: '09:15 October 10',
    },
    activities: [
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
  },
  {
    id: 'TE03Y2026',
    slug: 'soict-alumni',
    name: 'SoICT Alumni Network',
    description: 'Standard Member Portal (Use to test 1-Passkey warning & 403 Admin Guard)',
    status: 'Active',
    role: 'USER',
    totp: {
      appName: 'Google Authenticator',
      connectedAt: '19:30 October 27',
    },
    activities: [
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
  },
];

const PortalContext = createContext<PortalContextValue | null>(null);

export function PortalProvider({ children }: { children: ReactNode }) {
  const me = useSessionMe();
  return <ScopedPortalProvider key={JSON.stringify([me.tenantSlug, me.tenantId, me.userId])}>{children}</ScopedPortalProvider>;
}

function ScopedPortalProvider({ children }: { children: ReactNode }) {
  const [user] = useState<PortalUser>(INITIAL_USER);
  const [tenants, setTenants] = useState<TenantData[]>(INITIAL_TENANTS);
  const [currentTenantId, setCurrentTenantId] = useState<string>(INITIAL_TENANTS[0].id);

  const currentTenant = useMemo(
    () => tenants.find((t) => t.id === currentTenantId) ?? tenants[0],
    [tenants, currentTenantId]
  );

  const switchTenant = (tenantId: string) => {
    setCurrentTenantId(tenantId);
  };

  const resetTotpTimestamp = () => {
    const now = new Date();
    const formatted = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ${now.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`;
    const logTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    const totpLog: ActivityItem = {
      id: `act_${Date.now()}`,
      title: 'TOTP reconfigured · Google Authenticator',
      device: 'Current browser',
      location: 'Hanoi, Vietnam',
      timestamp: logTime,
      isoDate: now.toISOString().slice(0, 10),
      category: 'TOTP',
      status: 'SUCCESS',
    };

    setTenants((prev) =>
      prev.map((t) =>
        t.id === currentTenantId
          ? {
              ...t,
              totp: { ...t.totp, connectedAt: formatted },
              activities: [totpLog, ...t.activities],
            }
          : t
      )
    );
  };

  return (
    <PortalContext.Provider
      value={{
        user,
        tenants,
        currentTenant,
        switchTenant,
        resetTotpTimestamp,
      }}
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
