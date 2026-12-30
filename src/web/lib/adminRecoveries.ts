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

export interface AdminRecoveryRequestItem {
  id: string;
  userId: string;
  username: string;
  fullName: string | null;
  email: string | null;
  createdAt: number;
}

export interface AdminRecoveryRequestsQuery {
  page: number;
  pageSize: number;
}

export interface AdminRecoveryRequestsResult {
  requests: AdminRecoveryRequestItem[];
  total: number;
  page: number;
  pageSize: number;
}

export async function loadRecoveryRequests(
  slug: string,
  query: AdminRecoveryRequestsQuery,
  signal?: AbortSignal,
): Promise<AdminRecoveryRequestsResult> {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(name, String(value));
  }
  let res: Response;
  try {
    res = await fetch(`${tenantPathFor(slug, '/api/v1/admin/recovery-requests')}?${params}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new Error('Network error. Check your connection and try again.');
  }
  const body = (await res.json().catch(() => null)) as
    | ({ ok?: boolean; error?: string } & Partial<AdminRecoveryRequestsResult>)
    | null;
  if (!res.ok) {
    throw new Error(res.status !== 500 && body?.error ? body.error : 'Unable to load requests.');
  }
  if (body?.ok !== true || !Array.isArray(body.requests)) {
    throw new Error('Unable to load requests.');
  }
  return {
    requests: body.requests,
    total: body.total ?? 0,
    page: body.page ?? query.page,
    pageSize: body.pageSize ?? query.pageSize,
  };
}

// Dismisses an open recovery request without issuing a link. The server answers 404 for an unknown request.
export async function dismissRecoveryRequest(slug: string, requestId: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(
      tenantPathFor(slug, `/api/v1/admin/recovery-requests/${encodeURIComponent(requestId)}/dismiss`),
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
