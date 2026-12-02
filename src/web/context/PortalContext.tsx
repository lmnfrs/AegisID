import { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

export type AccountStatus = 'ACTIVE' | 'PENDING_ENROLLMENT';
export type TenantRole = 'USER' | 'ADMIN';

export interface PasskeyItem {
  id: string;
  nickname: string;
  deviceInfo: string;
  type: 'platform' | 'cross-platform';
  createdAt: string;
  lastUsedAt: string;
  revoked?: boolean;
}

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
  lastSession: {
    serviceDomain: string;
    serviceName: string;
    location: string;
    time: string;
    passkeyId?: string;
    passkeyName: string;
    passkeyDevice: string;
  };
  passkeys: PasskeyItem[];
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
  addPasskey: (nickname: string, deviceInfo: string) => void;
  deletePasskey: (passkeyId: string) => void;
  resetTotpTimestamp: () => void;
  renamePasskey: (passkeyId: string, nextNickname: string) => void;
}

const INITIAL_USER: PortalUser = {
  id: 'usr_01J9X4K2M8N7P5Q3',
  username: 'Nguyen Van A',
  displayName: 'Nguyen Van A',
  email: 'a.nguyenvan@tenant.mail',
  status: 'ACTIVE',
};

const INITIAL_TENANTS: TenantData[] = [
  {
    id: 'TE01Y2026',
    slug: 'acme-corp',
    name: 'Tenant Company',
    description: 'Online Information Portal & Internal Workspace',
    status: 'Active',
    role: 'USER',
    lastSession: {
      passkeyId: 'pk_1',
      serviceDomain: 'ctt.tenant.company.vn',
      serviceName: 'Online Information Portal of Tenant Company',
      location: 'Hanoi, VietNam',
      time: '1 November at 19:30',
      passkeyName: 'My Phone',
      passkeyDevice: 'iPhone 16 Pro Max',
    },
    passkeys: [
      {
        id: 'pk_1',
        nickname: 'My Phone',
        deviceInfo: 'iPhone 16 Pro Max',
        type: 'platform',
        createdAt: '27/10/2026',
        lastUsedAt: '19:30 01/11/2026',
      },
    ],
    totp: {
      appName: 'Google Authenticator',
      connectedAt: '19:30 October 27',
    },
    activities: [
      {
        id: 'act_1',
        title: 'Signed in · Passkey',
        device: 'Safari on iPhone',
        location: 'Hanoi, Vietnam',
        timestamp: '13:23 08/10/2026',
        isoDate: '2026-10-08',
        category: 'SIGN_IN',
        status: 'SUCCESS',
      },
      {
        id: 'act_2',
        title: 'Signed in · Passkey',
        device: 'Chrome on Windows',
        location: 'Approx. location',
        timestamp: '13:23 08/10/2026',
        isoDate: '2026-10-08',
        category: 'SIGN_IN',
        status: 'FAIL',
      },
      {
        id: 'act_3',
        title: 'Passkey bound · My Phone',
        device: 'Safari on iPhone',
        location: 'Hanoi, Vietnam',
        timestamp: '19:25 27/10/2026',
        isoDate: '2026-10-27',
        category: 'PASSKEY',
        status: 'SUCCESS',
      },
      {
        id: 'act_4',
        title: 'TOTP configured · Google Authenticator',
        device: 'Safari on iPhone',
        location: 'Hanoi, Vietnam',
        timestamp: '19:30 27/10/2026',
        isoDate: '2026-10-27',
        category: 'TOTP',
        status: 'SUCCESS',
      },
    ],
  },
  {
    id: 'TE02Y2026',
    slug: 'bk-labs',
    name: 'SoICT Research Lab',
    description: 'Academic Identity & Lab Portal',
    status: 'Active',
    role: 'ADMIN',
    lastSession: {
      passkeyId: 'pk_101',
      serviceDomain: 'portal.soict.edu.vn',
      serviceName: 'SoICT Student & Research Portal',
      location: 'Hanoi, VietNam',
      time: '29 November at 09:15',
      passkeyName: 'Work Laptop',
      passkeyDevice: 'Windows PC (Edge)',
    },
    passkeys: [
      {
        id: 'pk_101',
        nickname: 'Work Laptop',
        deviceInfo: 'Windows PC (Edge)',
        type: 'platform',
        createdAt: '10/11/2026',
        lastUsedAt: '09:15 29/11/2026',
      },
      {
        id: 'pk_102',
        nickname: 'Samsung G Fold',
        deviceInfo: 'Android Chrome · Backup Device',
        type: 'cross-platform',
        createdAt: '12/11/2026',
        lastUsedAt: '14:02 25/11/2026',
      },
    ],
    totp: {
      appName: 'Google Authenticator',
      connectedAt: '10:05 November 10',
    },
    activities: [
      {
        id: 'act_101',
        title: 'Signed in · Passkey',
        device: 'Edge on Windows',
        location: 'Hanoi, Vietnam',
        timestamp: '09:15 29/11/2026',
        isoDate: '2026-11-29',
        category: 'SIGN_IN',
        status: 'SUCCESS',
      },
    ],
  },
];

const PortalContext = createContext<PortalContextValue | null>(null);

export function PortalProvider({ children }: { children: ReactNode }) {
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

  const addPasskey = (nickname: string, deviceInfo: string) => {
    const now = new Date();
    const formattedTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    const newItem: PasskeyItem = {
      id: `pk_${Date.now()}`,
      nickname,
      deviceInfo,
      type: 'platform',
      createdAt: formattedTime,
      lastUsedAt: 'Just now',
    };
    const newActivity: ActivityItem = {
      id: `act_${Date.now()}`,
      title: `Passkey added · ${nickname}`,
      device: deviceInfo,
      location: 'Hanoi, Vietnam',
      timestamp: formattedTime,
      isoDate: now.toISOString().slice(0, 10),
      category: 'PASSKEY',
      status: 'SUCCESS',
    };

    setTenants((prev) =>
      prev.map((t) =>
        t.id === currentTenantId
          ? { ...t, passkeys: [...t.passkeys, newItem], activities: [newActivity, ...t.activities] }
          : t
      )
    );
  };

  const deletePasskey = (passkeyId: string) => {
    setTenants((prev) =>
      prev.map((t) => {
        if (t.id !== currentTenantId) return t;
        // If there's only one passkey left, don't allow deletion.
        if (t.passkeys.length <= 1) return t;
        const target = t.passkeys.find((p) => p.id === passkeyId);
        const now = new Date();
        const formattedTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
        const revokeLog: ActivityItem = {
          id: `act_${Date.now()}`,
          title: `Passkey revoked · ${target?.nickname ?? 'Device'}`,
          device: target?.deviceInfo ?? 'Browser',
          location: 'Hanoi, Vietnam',
          timestamp: formattedTime,
          isoDate: now.toISOString().slice(0, 10),
          category: 'PASSKEY',
          status: 'SUCCESS',
        };
        return {
          ...t,
          passkeys: t.passkeys.filter((p) => p.id !== passkeyId),
          activities: [revokeLog, ...t.activities],
        };
      })
    );
  };

  const renamePasskey = (passkeyId: string, nextNickname: string) => {
    const trimmed = nextNickname.trim();
    if (!trimmed) return;
    setTenants((prev) =>
      prev.map((t) => {
        if (t.id !== currentTenantId) return t;
        return {
          ...t,
          passkeys: t.passkeys.map((p) =>
            p.id === passkeyId ? { ...p, nickname: trimmed } : p
          ),
          lastSession:
            t.lastSession.passkeyId === passkeyId
              ? { ...t.lastSession, passkeyName: trimmed }
              : t.lastSession,
        };
      })
    );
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
        addPasskey,
        deletePasskey,
        resetTotpTimestamp,
        renamePasskey,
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