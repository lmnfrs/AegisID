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

export interface BulkSuspendPreview {
  eligibleUsers: ManagedUser[];
  protectedAdmins: ManagedUser[];
  skippedNonActive: ManagedUser[];
}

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
