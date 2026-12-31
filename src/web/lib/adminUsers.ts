import type { ManagedUser } from './adminTypes';
import { tenantPathFor } from './tenantPath';

type ApiUser = {
  id: string;
  username: string;
  fullName: string | null;
  email: string | null;
  emailVerified: boolean;
  role: 'admin' | 'user';
  passkeyCount: number;
  totpEnabled: boolean;
  lastLoginAt: number | null;
  createdAt: number;
  status: 'active' | 'suspended';
};

export type AdminUsersQuery = {
  page: number; pageSize: number; q?: string; date?: string;
  role?: 'admin' | 'user'; status?: 'active' | 'pending_enrollment' | 'disabled';
};
export type AdminUsersResult = { users: ManagedUser[]; page: number; pageSize: number; total: number };
const pending = new Map<string, Promise<AdminUsersResult>>();

export function loadAdminUsers(slug: string, tenantId: string, userId: string, query: AdminUsersQuery): Promise<AdminUsersResult> {
  const key = JSON.stringify([slug, tenantId, userId, query]);
  const existing = pending.get(key);
  if (existing) return existing;
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(name, String(value));
  }
  const request = fetch(`${tenantPathFor(slug, '/api/v1/admin/users')}?${params}`, {
    credentials: 'same-origin', headers: { Accept: 'application/json' },
  }).then(async (res) => {
    if (!res.ok) throw new Error('Unable to load users.');
    const body = await res.json() as { ok?: boolean; users?: ApiUser[]; page: number; pageSize: number; total: number } | null;
    if (body?.ok !== true || !Array.isArray(body.users)) throw new Error('Unable to load users.');
    return { page: body.page, pageSize: body.pageSize, total: body.total, users: body.users.map((user): ManagedUser => ({
      id: user.id,
      name: user.fullName?.trim() || user.username,
      email: user.email ?? '',
      emailVerified: user.emailVerified === true,
      role: user.role === 'admin' ? 'ADMIN' : 'USER',
      passkeyCount: user.passkeyCount,
      totpEnabled: user.totpEnabled,
      lastLogin: user.lastLoginAt === null ? 'Unavailable' : new Date(user.lastLoginAt).toLocaleString(),
      createdAt: new Date(user.createdAt).toISOString().slice(0, 10),
      status: user.passkeyCount > 0 ? 'ACTIVE' : 'PENDING_ENROLLMENT',
      disabled: user.status === 'suspended',
    })) };
  }).finally(() => { pending.delete(key); });
  pending.set(key, request);
  return request;
}

export interface NewAdminUser {
  username: string;
  fullName: string;
  email: string;
  role: 'admin' | 'user';
}

// Errors carry the server's message. These routes return safe, specific text for 502 and 503 too.
async function send(slug: string, path: string, body: unknown): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(tenantPathFor(slug, `/api/v1/admin${path}`), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Network error. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & Record<string, unknown>) | null;
  if (!res.ok || data?.ok !== true) {
    throw new Error(res.status !== 500 && data?.error ? data.error : 'Something went wrong. Please try again.');
  }
  return data;
}

async function post(slug: string, path: string, body: unknown): Promise<void> {
  await send(slug, path, body);
}

export function createAdminUser(slug: string, user: NewAdminUser): Promise<void> {
  return post(slug, '/users', user);
}

// Emails a new enrollment link. Any earlier link for this user stops working.
export function inviteAdminUser(slug: string, userId: string): Promise<void> {
  return post(slug, `/users/${encodeURIComponent(userId)}/invitation`, {});
}

export type BulkInviteResult = { sent: string[]; failed: string[]; skipped: string[] };

// Emails one enrollment link per listed user. Any earlier link for each user stops working.
// A successful response can still list users in failed; the caller decides how to show them.
export async function inviteAdminUsers(slug: string, userIds: string[]): Promise<BulkInviteResult> {
  const data = await send(slug, '/users/invitations', { userIds });
  const { sent, failed, skipped } = data;
  if (!Array.isArray(sent) || !Array.isArray(failed) || !Array.isArray(skipped)) {
    throw new Error('Something went wrong. Please try again.');
  }
  return { sent: sent as string[], failed: failed as string[], skipped: skipped as string[] };
}

// Emails a single-use recovery link (15 minutes). Finishing it replaces passkeys, signs the user out
// everywhere and removes the authenticator app. Any earlier recovery link for this user stops working.
export function startAssistedRecovery(slug: string, userId: string): Promise<void> {
  return post(slug, `/users/${encodeURIComponent(userId)}/recovery`, {});
}

// Sets every listed user to active or suspended. The server applies all of them or none.
export function setUsersStatus(slug: string, userIds: string[], status: 'active' | 'suspended'): Promise<void> {
  return post(slug, '/users/status', { userIds, status });
}

// Grants or removes the administrator role. The server refuses changes to the signed-in administrator's own account.
export function setUserRole(slug: string, userId: string, role: 'admin' | 'user'): Promise<void> {
  return post(slug, `/users/${encodeURIComponent(userId)}/role`, { role });
}
