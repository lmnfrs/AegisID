import type { ManagedUser } from '../context/mock/AdminContext';
import { tenantPathFor } from './tenantPath';

type ApiUser = {
  id: string;
  username: string;
  fullName: string | null;
  email: string | null;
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
export type AdminUsersResult = { users: ManagedUser[]; page: number; pageSize: number; total: number; activeAdminCount: number };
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
    const body = await res.json() as { ok?: boolean; users?: ApiUser[]; page: number; pageSize: number; total: number; activeAdminCount: number } | null;
    if (body?.ok !== true || !Array.isArray(body.users)) throw new Error('Unable to load users.');
    return { page: body.page, pageSize: body.pageSize, total: body.total, activeAdminCount: body.activeAdminCount, users: body.users.map((user): ManagedUser => ({
      id: user.id,
      name: user.fullName?.trim() || user.username,
      email: user.email ?? '',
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
