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
};

const pending = new Map<string, Promise<ManagedUser[]>>();

export function loadAdminUsers(slug: string, tenantId: string, userId: string): Promise<ManagedUser[]> {
  const key = JSON.stringify([slug, tenantId, userId]);
  const existing = pending.get(key);
  if (existing) return existing;
  const request = fetch(tenantPathFor(slug, '/api/v1/admin/users'), {
    credentials: 'same-origin', headers: { Accept: 'application/json' },
  }).then(async (res) => {
    if (!res.ok) throw new Error('Unable to load users.');
    const body = await res.json() as { ok?: boolean; users?: ApiUser[] } | null;
    if (body?.ok !== true || !Array.isArray(body.users)) throw new Error('Unable to load users.');
    return body.users.map((user): ManagedUser => ({
      id: user.id,
      name: user.fullName?.trim() || user.username,
      email: user.email ?? '',
      role: user.role === 'admin' ? 'ADMIN' : 'USER',
      passkeyCount: user.passkeyCount,
      totpEnabled: user.totpEnabled,
      lastLogin: user.lastLoginAt === null ? 'Unavailable' : new Date(user.lastLoginAt).toLocaleString(),
      createdAt: new Date(user.createdAt).toISOString().slice(0, 10),
      status: user.passkeyCount > 0 ? 'ACTIVE' : 'PENDING_ENROLLMENT',
      disabled: false,
    }));
  }).finally(() => { pending.delete(key); });
  pending.set(key, request);
  return request;
}
