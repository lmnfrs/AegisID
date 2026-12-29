import { tenantPathFor } from './tenantPath';

export type AdminRecoveryStatus = 'pending' | 'opened' | 'completed' | 'cancelled' | 'expired';

export interface AdminRecoveryItem {
  id: string;
  userId: string;
  username: string;
  fullName: string | null;
  email: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: number;
  expiresAt: number;
  openedAt: number | null;
  completedAt: number | null;
  cancelledAt: number | null;
  status: AdminRecoveryStatus;
}

export interface AdminRecoveriesQuery {
  page: number;
  pageSize: number;
  status?: AdminRecoveryStatus;
  q?: string;
}

export interface AdminRecoveriesResult {
  recoveries: AdminRecoveryItem[];
  total: number;
  page: number;
  pageSize: number;
}

export async function loadAdminRecoveries(
  slug: string,
  query: AdminRecoveriesQuery,
  signal?: AbortSignal,
): Promise<AdminRecoveriesResult> {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(name, String(value));
  }
  let res: Response;
  try {
    res = await fetch(`${tenantPathFor(slug, '/api/v1/admin/recoveries')}?${params}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new Error('Network error. Check your connection and try again.');
  }
  const body = (await res.json().catch(() => null)) as
    | ({ ok?: boolean; error?: string } & Partial<AdminRecoveriesResult>)
    | null;
  if (!res.ok) {
    throw new Error(res.status !== 500 && body?.error ? body.error : 'Unable to load recoveries.');
  }
  if (body?.ok !== true || !Array.isArray(body.recoveries)) {
    throw new Error('Unable to load recoveries.');
  }
  return {
    recoveries: body.recoveries,
    total: body.total ?? 0,
    page: body.page ?? query.page,
    pageSize: body.pageSize ?? query.pageSize,
  };
}

// Cancels a pending or opened recovery. The server answers 409 once the recovery has already finished.
export async function cancelAdminRecovery(slug: string, recoveryId: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(
      tenantPathFor(slug, `/api/v1/admin/recoveries/${encodeURIComponent(recoveryId)}/cancel`),
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
    );
  } catch {
    throw new Error('Network error. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!res.ok || data?.ok !== true) {
    throw new Error(res.status !== 500 && data?.error ? data.error : 'Something went wrong. Please try again.');
  }
}
