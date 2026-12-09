// MOCK DATA: this store is seeded with fake tenants, users and activity, and its roles are not
// checked by the server. Do not use it as an authorization source. Replace it with API-backed state.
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

export interface AuditLogEntry {
  no: string;
  action: string;
  status: 'SUCCESS' | 'FAILED';
  actor: string;
  actorId: string;
  target: string;
  time: string;
  isoDate: string; // YYYY-MM-DD
  ip: string;
  userAgent: string;
  detail: string;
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

interface TenantAdminState {
  users: ManagedUser[];
  services: OidcService[];
  auditLogs: AuditLogEntry[];
  recoveryRequests: RecoveryRequestItem[];
}

interface AdminContextValue {
  users: ManagedUser[];
  services: OidcService[];
  auditLogs: AuditLogEntry[];
  recoveryRequests: RecoveryRequestItem[];
  pendingRecoveryCount: number;
  addUser: (payload: { name: string; email: string; role: ManagedUserRole }) => void;
  approveEnrollment: (userId: string) => void;
  approveEnrollmentsBulk: (userIds: string[]) => number;
  toggleUserRole: (userId: string) => void;
  toggleUserSuspend: (userId: string) => void;
  suspendUsersBulk: (userIds: string[], reason?: string) => number;
  addService: (payload: {
    name: string;
    clientId?: string;
    clientType: OidcClientType;
    url: string;
    redirectUris: string[];
    postLogoutRedirectUris: string[];
    scopes: string[];
  }) => { service: OidcService; oneTimeSecret: string | null };
  updateService: (
    serviceId: string,
    patch: Partial<
      Pick<OidcService, 'name' | 'url' | 'status' | 'redirectUris' | 'postLogoutRedirectUris' | 'scopes'>
    >
  ) => void;
  setServicesStatusBulk: (
    serviceIds: string[],
    nextStatus: OidcService['status'],
    reason?: string
  ) => number;
  resolveRecoveryRequest: (requestId: string, decision: 'APPROVED' | 'REJECTED', note?: string) => void;
}

const EMPTY_ADMIN_STATE: TenantAdminState = {
  users: [],
  services: [],
  auditLogs: [],
  recoveryRequests: [],
};

const INITIAL_ADMIN_DATA: Record<string, TenantAdminState> = {
  'hust-soict': {
    users: [
      {
        id: 'usr_hust_01',
        name: 'Admin SoICT',
        email: 'admin@soict.hust.local',
        role: 'ADMIN',
        passkeyCount: 2,
        totpEnabled: true,
        lastLogin: '17:07 04/12/2026',
        createdAt: '2026-10-12',
        status: 'ACTIVE',
        disabled: false,
      },
      {
        id: 'usr_hust_02',
        name: 'Nguyễn Văn An',
        email: 'an.nv@soict.hust.local',
        role: 'USER',
        passkeyCount: 2,
        totpEnabled: true,
        lastLogin: '14:22 04/12/2026',
        createdAt: '2026-10-15',
        status: 'ACTIVE',
        disabled: false,
      },
      {
        id: 'usr_hust_03',
        name: 'Trần Minh Bình',
        email: 'binh.tm@soict.hust.local',
        role: 'USER',
        passkeyCount: 0,
        totpEnabled: false,
        lastLogin: '-',
        createdAt: '2026-12-01',
        status: 'PENDING_ENROLLMENT',
        disabled: false,
      },
      {
        id: 'usr_hust_04',
        name: 'Lê Quốc Cường',
        email: 'cuong.lq@soict.hust.local',
        role: 'USER',
        passkeyCount: 1,
        totpEnabled: true,
        lastLogin: '09:15 28/11/2026',
        createdAt: '2026-10-20',
        status: 'ACTIVE',
        disabled: true,
      },
    ],
    services: [
      {
        id: '#23456',
        clientId: 'hust-sis-web',
        clientType: 'PUBLIC',
        name: 'HUST SIS Portal',
        status: 'ACTIVE',
        url: 'http://localhost:5174',
        redirectUris: ['http://localhost:5174/callback'],
        postLogoutRedirectUris: ['http://localhost:5174/'],
        scopes: ['openid', 'profile', 'email'],
        createdAt: '2026-10-01',
      },
      {
        id: '#23457',
        clientId: 'hust-lms-web',
        clientType: 'PUBLIC',
        name: 'HUST LMS Hub',
        status: 'ACTIVE',
        url: 'http://localhost:5175',
        redirectUris: ['http://localhost:5175/callback'],
        postLogoutRedirectUris: ['http://localhost:5175/'],
        scopes: ['openid', 'profile', 'email'],
        createdAt: '2026-10-05',
      },
    ],
    auditLogs: [
      {
        no: '23466',
        action: 'User Login',
        status: 'FAILED',
        actor: 'Lê Quốc Cường',
        actorId: 'usr_hust_04',
        target: 'hust-sis-web',
        time: '12:44 04/12/2026',
        isoDate: '2026-12-04',
        ip: '118.70.129.44',
        userAgent: 'Chrome 131 on Windows 11',
        detail: 'Rejected authorization request: account is disabled by Tenant Administrator.',
      },
      {
        no: '23465',
        action: 'Add User',
        status: 'SUCCESS',
        actor: 'Admin SoICT',
        actorId: 'usr_hust_01',
        target: 'binh.tm@soict.hust.local',
        time: '12:10 04/12/2026',
        isoDate: '2026-12-04',
        ip: '14.232.164.12',
        userAgent: 'Edge 131 on Windows 11',
        detail: 'Created user Trần Minh Bình (USER) in PENDING_ENROLLMENT status.',
      },
      {
        no: '23464',
        action: 'User Login',
        status: 'SUCCESS',
        actor: 'Nguyễn Văn An',
        actorId: 'usr_hust_02',
        target: 'hust-lms-web',
        time: '10:25 04/12/2026',
        isoDate: '2026-12-04',
        ip: '171.244.18.90',
        userAgent: 'Chrome 131 on Windows 11',
        detail: 'SSO authorization code issued seamlessly via existing hust-soict session.',
      },
      {
        no: '23463',
        action: 'User Login',
        status: 'SUCCESS',
        actor: 'Nguyễn Văn An',
        actorId: 'usr_hust_02',
        target: 'hust-sis-web',
        time: '10:20 04/12/2026',
        isoDate: '2026-12-04',
        ip: '171.244.18.90',
        userAgent: 'Chrome 131 on Windows 11',
        detail: 'Authenticated with Passkey (UV=required, AAL2) and PKCE S256.',
      },
    ],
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
    users: [
      {
        id: 'usr_nova_01',
        name: 'Admin NovaCorp',
        email: 'admin@novacorp.local',
        role: 'ADMIN',
        passkeyCount: 2,
        totpEnabled: true,
        lastLogin: '16:12 04/12/2026',
        createdAt: '2026-10-10',
        status: 'ACTIVE',
        disabled: false,
      },
      {
        id: 'usr_nova_02',
        name: 'Phạm Thu Hà',
        email: 'ha.pt@novacorp.local',
        role: 'USER',
        passkeyCount: 2,
        totpEnabled: true,
        lastLogin: '15:30 04/12/2026',
        createdAt: '2026-10-14',
        status: 'ACTIVE',
        disabled: false,
      },
    ],
    services: [
      {
        id: '#31001',
        clientId: 'novacorp-hr-web',
        clientType: 'PUBLIC',
        name: 'NovaCorp HR',
        status: 'ACTIVE',
        url: 'http://localhost:5176',
        redirectUris: ['http://localhost:5176/callback'],
        postLogoutRedirectUris: ['http://localhost:5176/'],
        scopes: ['openid', 'profile', 'email'],
        createdAt: '2026-10-10',
      },
      {
        id: '#31002',
        clientId: 'novacorp-wiki-web',
        clientType: 'CONFIDENTIAL',
        name: 'NovaCorp Wiki',
        status: 'ACTIVE',
        url: 'http://localhost:5177',
        redirectUris: ['http://localhost:5177/callback'],
        postLogoutRedirectUris: ['http://localhost:5177/'],
        scopes: ['openid', 'profile', 'email'],
        createdAt: '2026-10-18',
      },
    ],
    auditLogs: [
      {
        no: '31012',
        action: 'Cross-Tenant Blocked',
        status: 'FAILED',
        actor: 'an.nv@soict.hust.local',
        actorId: 'usr_hust_02',
        target: 'novacorp-hr-web',
        time: '15:45 04/12/2026',
        isoDate: '2026-12-04',
        ip: '171.244.18.90',
        userAgent: 'Chrome 131 on Windows 11',
        detail: 'Blocked cross-tenant SSO attempt from tenant "hust-soict" into "novacorp".',
      },
      {
        no: '31011',
        action: 'User Login',
        status: 'SUCCESS',
        actor: 'Phạm Thu Hà',
        actorId: 'usr_nova_02',
        target: 'novacorp-hr-web',
        time: '15:30 04/12/2026',
        isoDate: '2026-12-04',
        ip: '203.113.152.19',
        userAgent: 'Safari 18 on macOS',
        detail: 'Issued id_token with aud="novacorp-hr-web" and tenant="novacorp".',
      },
    ],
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

function formatNow(): { time: string; isoDate: string } {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} ${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  return { time, isoDate: now.toISOString().slice(0, 10) };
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
  const { user, currentTenant } = usePortal();
  const [dataByTenant, setDataByTenant] = useState<Record<string, TenantAdminState>>(INITIAL_ADMIN_DATA);

  const tenantKey = currentTenant.slug;
  const currentState = Object.hasOwn(dataByTenant, tenantKey) ? dataByTenant[tenantKey] : EMPTY_ADMIN_STATE;

  const updateCurrentTenant = (updater: (prev: TenantAdminState) => TenantAdminState) => {
    setDataByTenant((prev) => {
      const existing = Object.hasOwn(prev, tenantKey) ? prev[tenantKey] : EMPTY_ADMIN_STATE;
      return {
        ...prev,
        [tenantKey]: updater(existing),
      };
    });
  };

  const makeAuditEntry = (action: string, target: string, detail: string): AuditLogEntry => {
    const { time, isoDate } = formatNow();
    return {
      no: String(Math.floor(24000 + (Date.now() % 60000))),
      action,
      status: 'SUCCESS',
      actor: user.displayName,
      actorId: user.id,
      target,
      time,
      isoDate,
      ip: '14.232.164.12',
      userAgent: 'Current Browser',
      detail,
    };
  };

  const addUser: AdminContextValue['addUser'] = ({ name, email, role }) => {
    const { isoDate } = formatNow();
    const newUser: ManagedUser = {
      id: `usr_${Date.now().toString().slice(-4)}`,
      name: name.trim(),
      email: email.trim(),
      role,
      passkeyCount: 0,
      totpEnabled: false,
      lastLogin: '-',
      createdAt: isoDate,
      status: 'PENDING_ENROLLMENT',
      disabled: false,
    };

    updateCurrentTenant((prev) => ({
      ...prev,
      users: [newUser, ...prev.users],
      auditLogs: [
        makeAuditEntry('Add User', newUser.email, `Created user ${newUser.name} (${role}) in PENDING_ENROLLMENT.`),
        ...prev.auditLogs,
      ],
    }));
  };

  const approveEnrollmentsBulk = (userIds: string[]): number => {
    const idSet = new Set(userIds);
    const eligibleUsers = currentState.users.filter(
      (u) => idSet.has(u.id) && u.status === 'PENDING_ENROLLMENT' && !u.disabled
    );

    if (eligibleUsers.length === 0) return 0;

    updateCurrentTenant((prev) => {
      const targets = prev.users.filter(
        (u) => idSet.has(u.id) && u.status === 'PENDING_ENROLLMENT' && !u.disabled
      );
      if (targets.length === 0) return prev;

      const maxNo = prev.auditLogs.reduce((max, log) => {
        const parsed = Number.parseInt(log.no, 10);
        return Number.isFinite(parsed) && parsed > max ? parsed : max;
      }, 23466);

      const newLogs: AuditLogEntry[] = targets.map((target, index) => ({
        ...makeAuditEntry(
          'Send Verification Email',
          target.email,
          targets.length > 1
            ? `Bulk enrollment approval (${targets.length} users): confirmed identity proofing and issued single-use Magic Link.`
            : 'Admin confirmed identity proofing and issued single-use Enrollment Magic Link.'
        ),
        no: String(maxNo + targets.length - index),
      }));

      return {
        ...prev,
        auditLogs: [...newLogs, ...prev.auditLogs],
      };
    });

    return eligibleUsers.length;
  };

  const approveEnrollment = (userId: string) => {
    approveEnrollmentsBulk([userId]);
  };

  const toggleUserRole = (userId: string) => {
    updateCurrentTenant((prev) => {
      const target = prev.users.find((u) => u.id === userId);
      if (!target) return prev;
      const nextRole: ManagedUserRole = target.role === 'ADMIN' ? 'USER' : 'ADMIN';
      return {
        ...prev,
        users: prev.users.map((u) => (u.id === userId ? { ...u, role: nextRole } : u)),
        auditLogs: [
          makeAuditEntry('Role Changed', target.email, `Updated tenant role from ${target.role} to ${nextRole}.`),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const toggleUserSuspend = (userId: string) => {
    updateCurrentTenant((prev) => {
      const target = prev.users.find((u) => u.id === userId);
      if (!target) return prev;
      const nextDisabled = !target.disabled;
      return {
        ...prev,
        users: prev.users.map((u) => (u.id === userId ? { ...u, disabled: nextDisabled } : u)),
        auditLogs: [
          makeAuditEntry(
            nextDisabled ? 'Disable User' : 'Enable User',
            target.email,
            `Set account disabled=${String(nextDisabled)} (status remains ${target.status}).`
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const suspendUsersBulk = (userIds: string[], reason?: string): number => {
    const { eligibleUsers } = resolveSuspendTargets(currentState.users, userIds);
    if (eligibleUsers.length === 0) return 0;

    const cleanReason = reason?.trim();

    updateCurrentTenant((prev) => {
      const { eligibleUsers: targets } = resolveSuspendTargets(prev.users, userIds);
      if (targets.length === 0) return prev;

      const targetIds = new Set(targets.map((u) => u.id));
      const maxNo = prev.auditLogs.reduce((max, log) => {
        const parsed = Number.parseInt(log.no, 10);
        return Number.isFinite(parsed) && parsed > max ? parsed : max;
      }, 23466);

      const newLogs: AuditLogEntry[] = targets.map((target, index) => ({
        ...makeAuditEntry(
          'Disable User',
          target.email,
          targets.length > 1
            ? `Bulk disable (${targets.length} users).${cleanReason ? ` Reason: ${cleanReason}` : ''}`
            : `Set account disabled=true.${cleanReason ? ` Reason: ${cleanReason}` : ''}`
        ),
        no: String(maxNo + targets.length - index),
      }));

      return {
        ...prev,
        users: prev.users.map((u) => (targetIds.has(u.id) ? { ...u, disabled: true } : u)),
        auditLogs: [...newLogs, ...prev.auditLogs],
      };
    });

    return eligibleUsers.length;
  };

  const addService: AdminContextValue['addService'] = ({
    name,
    clientId,
    clientType,
    url,
    redirectUris,
    postLogoutRedirectUris,
    scopes,
  }) => {
    const { isoDate } = formatNow();
    const numericId = String(Math.floor(25000 + (Date.now() % 70000)));
    const fallbackSlug = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const resolvedClientId =
      clientId?.trim() || `aegis-${fallbackSlug || 'app'}-${numericId.slice(-3)}`;

    const service: OidcService = {
      id: `#${numericId}`,
      clientId: resolvedClientId,
      clientType,
      name: name.trim(),
      status: 'ACTIVE',
      url: url.trim(),
      redirectUris,
      postLogoutRedirectUris,
      scopes,
      createdAt: isoDate,
    };

    const oneTimeSecret =
      clientType === 'CONFIDENTIAL' ? `aegis_sec_demo_${numericId}_9f4k2m8x7p3q` : null;

    updateCurrentTenant((prev) => ({
      ...prev,
      services: [service, ...prev.services],
      auditLogs: [
        makeAuditEntry(
          'Create OIDC Service',
          service.clientId,
          `Registered ${clientType} client "${service.name}" (${service.url}).`
        ),
        ...prev.auditLogs,
      ],
    }));

    return { service, oneTimeSecret };
  };

  const updateService: AdminContextValue['updateService'] = (serviceId, patch) => {
    updateCurrentTenant((prev) => {
      const target = prev.services.find((s) => s.id === serviceId);
      if (!target) return prev;
      return {
        ...prev,
        services: prev.services.map((s) => (s.id === serviceId ? { ...s, ...patch } : s)),
        auditLogs: [
          makeAuditEntry('Update OIDC Service', target.clientId, `Updated configuration for "${patch.name ?? target.name}".`),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const setServicesStatusBulk: AdminContextValue['setServicesStatusBulk'] = (
    serviceIds,
    nextStatus,
    reason
  ) => {
    const idSet = new Set(serviceIds);
    const eligible = currentState.services.filter(
      (s) => idSet.has(s.id) && s.status !== nextStatus
    );
    if (eligible.length === 0) return 0;

    const cleanReason = reason?.trim();

    updateCurrentTenant((prev) => {
      const targets = prev.services.filter(
        (s) => idSet.has(s.id) && s.status !== nextStatus
      );
      if (targets.length === 0) return prev;

      const targetIds = new Set(targets.map((s) => s.id));
      const maxNo = prev.auditLogs.reduce((max, log) => {
        const parsed = Number.parseInt(log.no, 10);
        return Number.isFinite(parsed) && parsed > max ? parsed : max;
      }, 23466);

      const actionName =
        nextStatus === 'ACTIVE' ? 'Activate OIDC Service' : 'Deactivate OIDC Service';

      const newLogs: AuditLogEntry[] = targets.map((target, index) => ({
        ...makeAuditEntry(
          actionName,
          target.clientId,
          targets.length > 1
            ? `Bulk ${nextStatus === 'ACTIVE' ? 'activate' : 'deactivate'} (${targets.length} services) for "${target.name}".${cleanReason ? ` Reason: ${cleanReason}` : ''}`
            : `Changed service "${target.name}" status to ${nextStatus}.${cleanReason ? ` Reason: ${cleanReason}` : ''}`
        ),
        no: String(maxNo + targets.length - index),
      }));

      return {
        ...prev,
        services: prev.services.map((s) =>
          targetIds.has(s.id) ? { ...s, status: nextStatus } : s
        ),
        auditLogs: [...newLogs, ...prev.auditLogs],
      };
    });

    return eligible.length;
  };

  const resolveRecoveryRequest: AdminContextValue['resolveRecoveryRequest'] = (
    requestId,
    decision,
    note
  ) => {
    updateCurrentTenant((prev) => {
      const target = prev.recoveryRequests.find((r) => r.id === requestId);
      if (!target) return prev;

      const detail =
        decision === 'APPROVED'
          ? `Approved recovery #${target.no} after identity re-proofing. Issued single-use recovery link.`
          : `Rejected recovery #${target.no}. Reason emailed to user: ${note?.trim() || 'No reason provided.'}`;

      return {
        ...prev,
        recoveryRequests: prev.recoveryRequests.map((r) =>
          r.id === requestId ? { ...r, status: decision } : r
        ),
        auditLogs: [
          makeAuditEntry(
            decision === 'APPROVED' ? 'Approve Assisted Recovery' : 'Reject Assisted Recovery',
            target.email,
            detail
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const pendingRecoveryCount = useMemo(
    () => currentState.recoveryRequests.filter((r) => r.status === 'PENDING').length,
    [currentState.recoveryRequests]
  );

  return (
    <AdminContext.Provider
      value={{
        users: currentState.users,
        services: currentState.services,
        auditLogs: currentState.auditLogs,
        recoveryRequests: currentState.recoveryRequests,
        pendingRecoveryCount,
        addUser,
        approveEnrollment,
        approveEnrollmentsBulk,
        toggleUserRole,
        toggleUserSuspend,
        suspendUsersBulk,
        addService,
        updateService,
        setServicesStatusBulk,
        resolveRecoveryRequest,
      }}
    >
      {children}
    </AdminContext.Provider>
  );
}

export function useAdmin(): AdminContextValue {
  const ctx = useContext(AdminContext);
  if (!ctx) {
    throw new Error('useAdmin must be used within an <AdminProvider>');
  }
  return ctx;
}
