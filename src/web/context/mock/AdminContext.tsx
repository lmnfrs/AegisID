// Recovery requests remain mock data and are not an authorization source.
import { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { usePortal } from './PortalContext';

export type ManagedUserRole = 'ADMIN' | 'USER';
export type ManagedUserStatus = 'ACTIVE' | 'PENDING_ENROLLMENT';
export type EffectiveUserState = 'ACTIVE' | 'PENDING_ENROLLMENT' | 'DISABLED';
export type OidcClientType = 'PUBLIC' | 'CONFIDENTIAL';

export interface ManagedUser {
  id: string;
  name: string;
  email: string;
  role: ManagedUserRole;
  passkeyCount: number;
  totpEnabled: boolean;
  lastLogin: string;
  createdAt: string; // YYYY-MM-DD
  status: ManagedUserStatus;
  disabled: boolean;
}

export interface OidcService {
  id: string;
  clientId: string;
  clientType: OidcClientType;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  url: string;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  scopes: string[];
  createdAt: string; // YYYY-MM-DD
}

export interface RecoveryRequestItem {
  id: string;
  no: string;
  userName: string;
  uid: string;
  email: string;
  time: string;
  isoDate: string; // YYYY-MM-DD
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reason?: string;
}

export interface BulkSuspendPreview {
  eligibleUsers: ManagedUser[];
  protectedAdmins: ManagedUser[];
  skippedNonActive: ManagedUser[];
}

interface TenantAdminState { recoveryRequests: RecoveryRequestItem[] }
interface AdminContextValue {
  recoveryRequests: RecoveryRequestItem[];
  pendingRecoveryCount: number;
  resolveRecoveryRequest: (requestId: string, decision: 'APPROVED' | 'REJECTED', note?: string) => void;
}
const EMPTY_ADMIN_STATE: TenantAdminState = { recoveryRequests: [] };

const INITIAL_ADMIN_DATA: Record<string, TenantAdminState> = {
  'hust-soict': {
    recoveryRequests: [
      {
        id: 'rec_hust_1',
        no: '23456',
        userName: 'Nguyễn Văn An',
        uid: 'usr_hust_02',
        email: 'an.nv@soict.hust.local',
        time: '11:20 04/12/2026',
        isoDate: '2026-12-04',
        status: 'PENDING',
        reason: 'Lost phone containing both primary Passkey and Google Authenticator app.',
      },
      {
        id: 'rec_hust_2',
        no: '23457',
        userName: 'Lê Quốc Cường',
        uid: 'usr_hust_04',
        email: 'cuong.lq@soict.hust.local',
        time: '09:05 04/12/2026',
        isoDate: '2026-12-04',
        status: 'PENDING',
        reason: 'Replaced laptop and factory-reset authenticator device.',
      },
    ],
  },
  novacorp: {
    recoveryRequests: [
      {
        id: 'rec_nova_1',
        no: '31005',
        userName: 'Phạm Thu Hà',
        uid: 'usr_nova_02',
        email: 'ha.pt@novacorp.local',
        time: '13:15 04/12/2026',
        isoDate: '2026-12-04',
        status: 'PENDING',
        reason: 'Switched work phone and need to re-bind Passkey and TOTP.',
      },
    ],
  },
};

export function getEffectiveUserState(user: ManagedUser): EffectiveUserState {
  if (user.disabled) return 'DISABLED';
  return user.status;
}

export function resolveSuspendTargets(
  allUsers: ManagedUser[],
  requestedIds: string[],
  activeAdminCount = allUsers.filter(
    (u) => u.role === 'ADMIN' && u.status === 'ACTIVE' && !u.disabled
  ).length
): BulkSuspendPreview {
  const idSet = new Set(requestedIds);
  const selected = allUsers.filter((u) => idSet.has(u.id));

  const activeSelected = selected.filter((u) => u.status === 'ACTIVE' && !u.disabled);
  const skippedNonActive = selected.filter((u) => u.status !== 'ACTIVE' || u.disabled);

  const selectedActiveAdmins = activeSelected.filter((u) => u.role === 'ADMIN');
  const remainingAdmins = activeAdminCount - selectedActiveAdmins.length;

  const protectedAdminIds = new Set<string>();
  if (remainingAdmins <= 0 && selectedActiveAdmins.length > 0) {
    protectedAdminIds.add(selectedActiveAdmins[0].id);
  }

  return {
    eligibleUsers: activeSelected.filter((u) => !protectedAdminIds.has(u.id)),
    protectedAdmins: activeSelected.filter((u) => protectedAdminIds.has(u.id)),
    skippedNonActive,
  };
}

const AdminContext = createContext<AdminContextValue | null>(null);

export function AdminProvider({ children }: { children: ReactNode }) {
  const { currentTenant } = usePortal();
  const [dataByTenant, setDataByTenant] = useState<Record<string, TenantAdminState>>(INITIAL_ADMIN_DATA);
  const tenantKey = currentTenant.slug;
  const currentState = dataByTenant[tenantKey] ?? EMPTY_ADMIN_STATE;
  const resolveRecoveryRequest: AdminContextValue['resolveRecoveryRequest'] = (requestId, decision) => {
    setDataByTenant((prev) => {
      const state = prev[tenantKey] ?? EMPTY_ADMIN_STATE;
      return { ...prev, [tenantKey]: { recoveryRequests: state.recoveryRequests.map((request) =>
        request.id === requestId ? { ...request, status: decision } : request
      ) } };
    });
  };
  const pendingRecoveryCount = useMemo(
    () => currentState.recoveryRequests.filter((request) => request.status === 'PENDING').length,
    [currentState.recoveryRequests]
  );
  return <AdminContext.Provider value={{ recoveryRequests: currentState.recoveryRequests, pendingRecoveryCount, resolveRecoveryRequest }}>{children}</AdminContext.Provider>;
}

export function useAdmin(): AdminContextValue {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('useAdmin must be used within an <AdminProvider>');
  return ctx;
}
