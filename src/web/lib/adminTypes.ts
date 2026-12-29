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
  self: ManagedUser | null;
  skippedNonActive: ManagedUser[];
}

export function getEffectiveUserState(user: ManagedUser): EffectiveUserState {
  if (user.disabled) return 'DISABLED';
  return user.status;
}

// The server refuses to change the signed-in administrator's own account, so that user is reported apart.
export function resolveSuspendTargets(selected: ManagedUser[], selfId: string): BulkSuspendPreview {
  const self = selected.find((u) => u.id === selfId) ?? null;
  const others = selected.filter((u) => u.id !== selfId);

  return {
    eligibleUsers: others.filter((u) => u.status === 'ACTIVE' && !u.disabled),
    self,
    skippedNonActive: others.filter((u) => u.status !== 'ACTIVE' || u.disabled),
  };
}
