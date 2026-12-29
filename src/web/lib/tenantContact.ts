import { tenantPathFor } from './tenantPath';

export type TenantContact = {
  email: string | null;
  phone: string | null;
  url: string | null;
  note: string | null;
};

export type SaveContactResult = { changed: boolean; contact: TenantContact };

type ContactResponse = { ok?: boolean; error?: unknown; changed?: unknown; contact?: unknown };

const GENERIC_ERROR = 'Something went wrong. Please try again.';
const NETWORK_ERROR = 'Network error. Check your connection and try again.';
const RATE_LIMIT_ERROR = 'Too many attempts. Wait a minute and try again.';

// Errors carry the server's message so useStepUpSubmit can detect the step-up text.
async function request(slug: string, path: string, init: RequestInit): Promise<ContactResponse> {
  let res: Response;
  try {
    res = await fetch(tenantPathFor(slug, path), {
      ...init,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch {
    throw new Error(NETWORK_ERROR);
  }
  const data = (await res.json().catch(() => null)) as ContactResponse | null;
  if (!res.ok || data?.ok !== true) {
    const serverError = typeof data?.error === 'string' && data.error ? data.error : null;
    if (res.status === 500) throw new Error(GENERIC_ERROR);
    if (serverError) throw new Error(serverError);
    if (res.status === 429) throw new Error(RATE_LIMIT_ERROR);
    throw new Error(GENERIC_ERROR);
  }
  return data;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function parseContact(value: unknown): TenantContact {
  if (!value || typeof value !== 'object') throw new Error(GENERIC_ERROR);
  const c = value as Record<string, unknown>;
  if (!isNullableString(c.email) || !isNullableString(c.phone) || !isNullableString(c.url) || !isNullableString(c.note)) {
    throw new Error(GENERIC_ERROR);
  }
  return { email: c.email, phone: c.phone, url: c.url, note: c.note };
}

export async function fetchContact(slug: string, signal?: AbortSignal): Promise<TenantContact> {
  const data = await request(slug, '/api/v1/dash/contact', {
    method: 'GET',
    signal,
  });
  return parseContact(data.contact);
}

export async function saveContact(slug: string, contact: TenantContact): Promise<SaveContactResult> {
  const data = await request(slug, '/api/v1/admin/contact', {
    method: 'PUT',
    body: JSON.stringify({
      email: contact.email,
      phone: contact.phone,
      url: contact.url,
      note: contact.note,
    }),
  });
  if (typeof data.changed !== 'boolean') throw new Error(GENERIC_ERROR);
  return { changed: data.changed, contact: parseContact(data.contact) };
}
