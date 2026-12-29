import { tenantPathFor } from './tenantPath';

export type ServiceStatus = 'active' | 'disabled';
export type OidcService = {
  clientId: string;
  clientUuid: string;
  name: string;
  redirectUri: string;
  createdAt: number;
  status: ServiceStatus;
  scopes: string[];
};
export type NewService = { name: string; clientId: string; redirectUri: string; scopes: string[] };
export type ServiceChanges = Partial<Pick<OidcService, 'name' | 'redirectUri' | 'scopes' | 'status'>>;

type ServiceResponse = { ok?: boolean; error?: string; changed?: boolean | number; service?: OidcService };

// Errors carry the server's message. These routes return safe, specific text for 502 and 503 too.
async function send(method: 'POST' | 'PATCH', slug: string, path: string, body: unknown): Promise<ServiceResponse> {
  let res: Response;
  try {
    res = await fetch(tenantPathFor(slug, `/api/v1/admin${path}`), {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Network error. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => null)) as ServiceResponse | null;
  if (!res.ok || data?.ok !== true) {
    throw new Error(res.status !== 500 && data?.error ? data.error : 'Something went wrong. Please try again.');
  }
  return data;
}

export async function createService(slug: string, input: NewService): Promise<void> {
  await send('POST', slug, '/services', input);
}

// Sends only the fields to change. A 403 "Confirm with an existing passkey first" is thrown as an Error for useStepUpSubmit.
export async function updateService(slug: string, clientUuid: string, changes: ServiceChanges): Promise<OidcService> {
  const data = await send('PATCH', slug, `/services/${encodeURIComponent(clientUuid)}`, changes);
  if (!data.service) throw new Error('Something went wrong. Please try again.');
  return data.service;
}

// Sets many apps to one status in one request. Returns how many changed. Apps already in that state are not counted.
export async function setServicesStatus(slug: string, clientUuids: string[], status: ServiceStatus): Promise<number> {
  const data = await send('POST', slug, '/services/status', { clientUuids, status });
  if (typeof data.changed !== 'number') throw new Error('Something went wrong. Please try again.');
  return data.changed;
}
