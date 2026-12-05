import { createContext, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { usePortal } from "./PortalContext";

export type ManagedUserRole = "ADMIN" | "USER";
export type ManagedUserStatus = "ACTIVE" | "PENDING_ENROLLMENT" | "SUSPENDED";
export type OidcClientType = "PUBLIC" | "CONFIDENTIAL";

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
}

export interface OidcService {
  id: string;
  clientId: string;
  clientType: OidcClientType;
  name: string;
  status: "ACTIVE" | "INACTIVE";
  url: string;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  scopes: string[];
  createdAt: string; // YYYY-MM-DD
}

export interface AuditLogEntry {
  no: string;
  action: string;
  status: "SUCCESS" | "FAILED";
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
  status: "PENDING" | "APPROVED" | "REJECTED";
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
  addUser: (payload: {
    name: string;
    email: string;
    role: ManagedUserRole;
  }) => void;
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
      Pick<
        OidcService,
        | "name"
        | "url"
        | "status"
        | "redirectUris"
        | "postLogoutRedirectUris"
        | "scopes"
      >
    >,
  ) => void;
  setServicesStatusBulk: (
    serviceIds: string[],
    nextStatus: OidcService["status"],
    reason?: string,
  ) => number;
  resolveRecoveryRequest: (
    requestId: string,
    decision: "APPROVED" | "REJECTED",
    note?: string,
  ) => void;
}

const EMPTY_ADMIN_STATE: TenantAdminState = {
  users: [],
  services: [],
  auditLogs: [],
  recoveryRequests: [],
};

// Mock initial data for demonstration
const INITIAL_ADMIN_DATA: Record<string, TenantAdminState> = {
  TE02Y2026: {
    users: [
      {
        id: "usr_1001",
        name: "Nguyen Van A",
        email: "a.nguyenvan@soict.edu.vn",
        role: "ADMIN",
        passkeyCount: 2,
        totpEnabled: true,
        lastLogin: "17:07 24/11/2026",
        createdAt: "2026-10-12",
        status: "ACTIVE",
      },
      {
        id: "usr_1002",
        name: "Natali Craig",
        email: "natali@soict.edu.vn",
        role: "USER",
        passkeyCount: 1,
        totpEnabled: true,
        lastLogin: "14:22 28/11/2026",
        createdAt: "2026-10-15",
        status: "ACTIVE",
      },
      {
        id: "usr_1003",
        name: "Tran Minh Duc",
        email: "duc.tm@soict.edu.vn",
        role: "USER",
        passkeyCount: 3,
        totpEnabled: true,
        lastLogin: "09:40 01/12/2026",
        createdAt: "2026-10-20",
        status: "ACTIVE",
      },
      {
        id: "usr_1004",
        name: "Le Thu Ha",
        email: "ha.lt@soict.edu.vn",
        role: "USER",
        passkeyCount: 0,
        totpEnabled: false,
        lastLogin: "-",
        createdAt: "2026-12-01",
        status: "PENDING_ENROLLMENT",
      },
      {
        id: "usr_1005",
        name: "Pham Quoc Bao",
        email: "bao.pq@soict.edu.vn",
        role: "USER",
        passkeyCount: 0,
        totpEnabled: false,
        lastLogin: "-",
        createdAt: "2026-12-02",
        status: "PENDING_ENROLLMENT",
      },
    ],
    services: [
      {
        id: "#23456",
        clientId: "aegis_ctt_prod",
        clientType: "CONFIDENTIAL",
        name: "CTT",
        status: "ACTIVE",
        url: "https://ctt.soict.edu.vn",
        redirectUris: ["https://ctt.soict.edu.vn/auth/callback"],
        postLogoutRedirectUris: ["https://ctt.soict.edu.vn/"],
        scopes: ["openid", "profile", "email"],
        createdAt: "2026-10-01",
      },
      {
        id: "#23457",
        clientId: "aegis_qldt_legacy",
        clientType: "CONFIDENTIAL",
        name: "QLDT",
        status: "INACTIVE",
        url: "https://qldt.soict.edu.vn",
        redirectUris: ["https://qldt.soict.edu.vn/oidc/cb"],
        postLogoutRedirectUris: ["https://qldt.soict.edu.vn/"],
        scopes: ["openid", "email"],
        createdAt: "2026-10-05",
      },
      {
        id: "#23458",
        clientId: "aegis_sis_portal",
        clientType: "PUBLIC",
        name: "SIS",
        status: "ACTIVE",
        url: "https://sis.soict.edu.vn",
        redirectUris: ["https://sis.soict.edu.vn/api/auth/callback"],
        postLogoutRedirectUris: ["https://sis.soict.edu.vn/"],
        scopes: ["openid", "profile", "email"],
        createdAt: "2026-10-12",
      },
      {
        id: "#23459",
        clientId: "aegis_exam_hub",
        clientType: "PUBLIC",
        name: "EXAM",
        status: "ACTIVE",
        url: "https://exam.soict.edu.vn",
        redirectUris: ["https://exam.soict.edu.vn/callback"],
        postLogoutRedirectUris: ["https://exam.soict.edu.vn/"],
        scopes: ["openid", "profile"],
        createdAt: "2026-11-18",
      },
    ],
    auditLogs: [
      {
        no: "23466",
        action: "Recover Passkey",
        status: "FAILED",
        actor: "Natali Craig",
        actorId: "usr_1002",
        target: "Passkey Recovery Session",
        time: "12:44 02/12/2026",
        isoDate: "2026-12-02",
        ip: "118.70.129.44",
        userAgent: "Chrome 131 on Windows 11",
        detail: "TOTP verification failed (attempt 2/5).",
      },
      {
        no: "23465",
        action: "Add User",
        status: "SUCCESS",
        actor: "Nguyen Van A",
        actorId: "usr_1001",
        target: "bao.pq@soict.edu.vn",
        time: "12:43 02/12/2026",
        isoDate: "2026-12-02",
        ip: "14.232.164.12",
        userAgent: "Edge 131 on Windows 11",
        detail: "Created user in PENDING_ENROLLMENT status.",
      },
      {
        no: "23464",
        action: "Send Verification Email",
        status: "SUCCESS",
        actor: "Nguyen Van A",
        actorId: "usr_1001",
        target: "ha.lt@soict.edu.vn",
        time: "10:15 01/12/2026",
        isoDate: "2026-12-01",
        ip: "14.232.164.12",
        userAgent: "Edge 131 on Windows 11",
        detail: "Approved enrollment and issued 10-minute Magic Link.",
      },
      {
        no: "23463",
        action: "Add Passkey",
        status: "SUCCESS",
        actor: "Tran Minh Duc",
        actorId: "usr_1003",
        target: "MacBook Pro Touch ID",
        time: "09:42 01/12/2026",
        isoDate: "2026-12-01",
        ip: "171.244.18.90",
        userAgent: "Safari 18 on macOS",
        detail: "Bound platform authenticator with UV=required.",
      },
      {
        no: "23462",
        action: "User Login",
        status: "FAILED",
        actor: "Natali Craig",
        actorId: "usr_1002",
        target: "aegis_ctt_prod",
        time: "08:11 30/11/2026",
        isoDate: "2026-11-30",
        ip: "118.70.129.44",
        userAgent: "Chrome 131 on Windows 11",
        detail: "WebAuthn assertion cancelled by user (NotAllowedError).",
      },
      {
        no: "23461",
        action: "User Login",
        status: "SUCCESS",
        actor: "Nguyen Van A",
        actorId: "usr_1001",
        target: "aegis_sis_portal",
        time: "09:15 29/11/2026",
        isoDate: "2026-11-29",
        ip: "14.232.164.12",
        userAgent: "Edge 131 on Windows 11",
        detail: "SSO session established via Passkey (AAL2).",
      },
    ],
    recoveryRequests: [
      {
        id: "rec_1",
        no: "23456",
        userName: "Natali Craig",
        uid: "usr_1002",
        email: "natali@soict.edu.vn",
        time: "11:20 03/12/2026",
        isoDate: "2026-12-03",
        status: "PENDING",
        reason:
          "Lost phone containing both primary Passkey and Google Authenticator app.",
      },
      {
        id: "rec_2",
        no: "23457",
        userName: "Tran Minh Duc",
        uid: "usr_1003",
        email: "duc.tm@soict.edu.vn",
        time: "15:05 03/12/2026",
        isoDate: "2026-12-03",
        status: "PENDING",
        reason: "Replaced laptop and factory-reset authenticator device.",
      },
      {
        id: "rec_3",
        no: "23458",
        userName: "Hoang Minh Quan",
        uid: "usr_1009",
        email: "quan.hm@soict.edu.vn",
        time: "08:45 04/12/2026",
        isoDate: "2026-12-04",
        status: "PENDING",
        reason: "Locked out after 5 failed TOTP attempts.",
      },
    ],
  },
};

function formatNow(): { time: string; isoDate: string } {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")} ${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()}`;
  return { time, isoDate: now.toISOString().slice(0, 10) };
}

export function resolveSuspendTargets(
  allUsers: ManagedUser[],
  requestedIds: string[],
): BulkSuspendPreview {
  const idSet = new Set(requestedIds);
  const selected = allUsers.filter((u) => idSet.has(u.id));
  const allActiveAdmins = allUsers.filter(
    (u) => u.role === "ADMIN" && u.status === "ACTIVE",
  );

  const activeSelected = selected.filter((u) => u.status === "ACTIVE");
  const skippedNonActive = selected.filter((u) => u.status !== "ACTIVE");

  const selectedActiveAdmins = activeSelected.filter((u) => u.role === "ADMIN");
  const remainingAdmins = allActiveAdmins.length - selectedActiveAdmins.length;

  // Always preserve at least one active Administrator in the tenant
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
  const [dataByTenant, setDataByTenant] =
    useState<Record<string, TenantAdminState>>(INITIAL_ADMIN_DATA);

  const currentState = dataByTenant[currentTenant.id] ?? EMPTY_ADMIN_STATE;

  const updateCurrentTenant = (
    updater: (prev: TenantAdminState) => TenantAdminState,
  ) => {
    setDataByTenant((prev) => {
      const existing = prev[currentTenant.id] ?? EMPTY_ADMIN_STATE;
      return {
        ...prev,
        [currentTenant.id]: updater(existing),
      };
    });
  };

  const makeAuditEntry = (
    action: string,
    target: string,
    detail: string,
  ): AuditLogEntry => {
    const { time, isoDate } = formatNow();
    return {
      no: String(Math.floor(24000 + (Date.now() % 60000))),
      action,
      status: "SUCCESS",
      actor: user.displayName,
      actorId: user.id,
      target,
      time,
      isoDate,
      ip: "14.232.164.12",
      userAgent: "Current Browser",
      detail,
    };
  };

  const addUser: AdminContextValue["addUser"] = ({ name, email, role }) => {
    const { isoDate } = formatNow();
    const newUser: ManagedUser = {
      id: `usr_${Date.now().toString().slice(-4)}`,
      name: name.trim(),
      email: email.trim(),
      role,
      passkeyCount: 0,
      totpEnabled: false,
      lastLogin: "-",
      createdAt: isoDate,
      status: "PENDING_ENROLLMENT",
    };

    updateCurrentTenant((prev) => ({
      ...prev,
      users: [newUser, ...prev.users],
      auditLogs: [
        makeAuditEntry(
          "Add User",
          newUser.email,
          `Created user ${newUser.name} (${role}) in PENDING_ENROLLMENT.`,
        ),
        ...prev.auditLogs,
      ],
    }));
  };

  const approveEnrollmentsBulk = (userIds: string[]): number => {
    const idSet = new Set(userIds);
    const eligibleUsers = currentState.users.filter(
      (u) => idSet.has(u.id) && u.status === "PENDING_ENROLLMENT",
    );

    if (eligibleUsers.length === 0) return 0;

    updateCurrentTenant((prev) => {
      const targets = prev.users.filter(
        (u) => idSet.has(u.id) && u.status === "PENDING_ENROLLMENT",
      );
      if (targets.length === 0) return prev;

      const maxNo = prev.auditLogs.reduce((max, log) => {
        const parsed = Number.parseInt(log.no, 10);
        return Number.isFinite(parsed) && parsed > max ? parsed : max;
      }, 23466);

      const newLogs: AuditLogEntry[] = targets.map((target, index) => ({
        ...makeAuditEntry(
          "Send Verification Email",
          target.email,
          targets.length > 1
            ? `Bulk enrollment approval (${targets.length} users): confirmed identity proofing and issued single-use Magic Link.`
            : "Admin confirmed identity proofing and issued single-use Enrollment Magic Link.",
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
      const nextRole: ManagedUserRole =
        target.role === "ADMIN" ? "USER" : "ADMIN";
      return {
        ...prev,
        users: prev.users.map((u) =>
          u.id === userId ? { ...u, role: nextRole } : u,
        ),
        auditLogs: [
          makeAuditEntry(
            "Role Changed",
            target.email,
            `Updated tenant role from ${target.role} to ${nextRole}.`,
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const toggleUserSuspend = (userId: string) => {
    updateCurrentTenant((prev) => {
      const target = prev.users.find((u) => u.id === userId);
      if (!target) return prev;
      const nextStatus: ManagedUserStatus =
        target.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
      return {
        ...prev,
        users: prev.users.map((u) =>
          u.id === userId ? { ...u, status: nextStatus } : u,
        ),
        auditLogs: [
          makeAuditEntry(
            nextStatus === "SUSPENDED" ? "Suspend User" : "Reactivate User",
            target.email,
            `Changed user status to ${nextStatus}.`,
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const suspendUsersBulk = (userIds: string[], reason?: string): number => {
    const { eligibleUsers } = resolveSuspendTargets(
      currentState.users,
      userIds,
    );
    if (eligibleUsers.length === 0) return 0;

    const cleanReason = reason?.trim();

    updateCurrentTenant((prev) => {
      const { eligibleUsers: targets } = resolveSuspendTargets(
        prev.users,
        userIds,
      );
      if (targets.length === 0) return prev;

      const targetIds = new Set(targets.map((u) => u.id));
      const maxNo = prev.auditLogs.reduce((max, log) => {
        const parsed = Number.parseInt(log.no, 10);
        return Number.isFinite(parsed) && parsed > max ? parsed : max;
      }, 23466);

      const newLogs: AuditLogEntry[] = targets.map((target, index) => ({
        ...makeAuditEntry(
          "Suspend User",
          target.email,
          targets.length > 1
            ? `Bulk suspend (${targets.length} users).${cleanReason ? ` Reason: ${cleanReason}` : ""}`
            : `Changed user status to SUSPENDED.${cleanReason ? ` Reason: ${cleanReason}` : ""}`,
        ),
        no: String(maxNo + targets.length - index),
      }));

      return {
        ...prev,
        users: prev.users.map((u) =>
          targetIds.has(u.id) ? { ...u, status: "SUSPENDED" } : u,
        ),
        auditLogs: [...newLogs, ...prev.auditLogs],
      };
    });

    return eligibleUsers.length;
  };

  const addService: AdminContextValue["addService"] = ({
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
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    const resolvedClientId =
      clientId?.trim() ||
      `aegis-${fallbackSlug || "app"}-${numericId.slice(-3)}`;

    const service: OidcService = {
      id: `#${numericId}`,
      clientId: resolvedClientId,
      clientType,
      name: name.trim(),
      status: "ACTIVE",
      url: url.trim(),
      redirectUris,
      postLogoutRedirectUris,
      scopes,
      createdAt: isoDate,
    };

    // Public Client (SPA + PKCE S256)
    const oneTimeSecret =
      clientType === "CONFIDENTIAL"
        ? `aegis_sec_demo_${numericId}_9f4k2m8x7p3q`
        : null;

    updateCurrentTenant((prev) => ({
      ...prev,
      services: [service, ...prev.services],
      auditLogs: [
        makeAuditEntry(
          "Create OIDC Service",
          service.clientId,
          `Registered ${clientType} client "${service.name}" (${service.url}).`,
        ),
        ...prev.auditLogs,
      ],
    }));

    return { service, oneTimeSecret };
  };

  const updateService: AdminContextValue["updateService"] = (
    serviceId,
    patch,
  ) => {
    updateCurrentTenant((prev) => {
      const target = prev.services.find((s) => s.id === serviceId);
      if (!target) return prev;
      return {
        ...prev,
        services: prev.services.map((s) =>
          s.id === serviceId ? { ...s, ...patch } : s,
        ),
        auditLogs: [
          makeAuditEntry(
            "Update OIDC Service",
            target.clientId,
            `Updated configuration for "${patch.name ?? target.name}".`,
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const setServicesStatusBulk: AdminContextValue["setServicesStatusBulk"] = (
    serviceIds,
    nextStatus,
    reason,
  ) => {
    const idSet = new Set(serviceIds);
    const eligible = currentState.services.filter(
      (s) => idSet.has(s.id) && s.status !== nextStatus,
    );
    if (eligible.length === 0) return 0;

    const cleanReason = reason?.trim();

    updateCurrentTenant((prev) => {
      const targets = prev.services.filter(
        (s) => idSet.has(s.id) && s.status !== nextStatus,
      );
      if (targets.length === 0) return prev;

      const targetIds = new Set(targets.map((s) => s.id));
      const maxNo = prev.auditLogs.reduce((max, log) => {
        const parsed = Number.parseInt(log.no, 10);
        return Number.isFinite(parsed) && parsed > max ? parsed : max;
      }, 23466);

      const actionName =
        nextStatus === "ACTIVE"
          ? "Activate OIDC Service"
          : "Deactivate OIDC Service";

      const newLogs: AuditLogEntry[] = targets.map((target, index) => ({
        ...makeAuditEntry(
          actionName,
          target.clientId,
          targets.length > 1
            ? `Bulk ${nextStatus === "ACTIVE" ? "activate" : "deactivate"} (${targets.length} services) for "${target.name}".${cleanReason ? ` Reason: ${cleanReason}` : ""}`
            : `Changed service "${target.name}" status to ${nextStatus}.${cleanReason ? ` Reason: ${cleanReason}` : ""}`,
        ),
        no: String(maxNo + targets.length - index),
      }));

      return {
        ...prev,
        services: prev.services.map((s) =>
          targetIds.has(s.id) ? { ...s, status: nextStatus } : s,
        ),
        auditLogs: [...newLogs, ...prev.auditLogs],
      };
    });

    return eligible.length;
  };

  const resolveRecoveryRequest: AdminContextValue["resolveRecoveryRequest"] = (
    requestId,
    decision,
    note,
  ) => {
    updateCurrentTenant((prev) => {
      const target = prev.recoveryRequests.find((r) => r.id === requestId);
      if (!target) return prev;

      const detail =
        decision === "APPROVED"
          ? `Approved recovery #${target.no} after identity re-proofing. Issued single-use recovery link.`
          : `Rejected recovery #${target.no}. Reason emailed to user: ${note?.trim() || "No reason provided."}`;

      return {
        ...prev,
        recoveryRequests: prev.recoveryRequests.map((r) =>
          r.id === requestId ? { ...r, status: decision } : r,
        ),
        auditLogs: [
          makeAuditEntry(
            decision === "APPROVED"
              ? "Approve Assisted Recovery"
              : "Reject Assisted Recovery",
            target.email,
            detail,
          ),
          ...prev.auditLogs,
        ],
      };
    });
  };

  const pendingRecoveryCount = useMemo(
    () =>
      currentState.recoveryRequests.filter((r) => r.status === "PENDING")
        .length,
    [currentState.recoveryRequests],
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
    throw new Error("useAdmin must be used within an <AdminProvider>");
  }
  return ctx;
}
