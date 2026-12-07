import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { tenantPathFor } from './tenantPath';

export interface ServerPasskey {
  id: string;
  nickname: string | null;
  transports: string[];
  createdAt: number;
  lastUsedAt: number | null;
}

export interface PasskeyItem {
  id: string;
  nickname: string;
  type: 'platform' | 'cross-platform' | 'unknown';
  createdAt: string;
  lastUsedAt: string;
}

// Error with a message that is safe to show to the user.
export class PasskeyApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'PasskeyApiError';
    this.status = status;
  }
}

function formatTime(timestamp: number | null): string {
  if (timestamp === null) return 'Never';
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
}

export function toPasskeyItem(item: ServerPasskey): PasskeyItem {
  const type = item.transports.includes('internal')
    ? 'platform'
    : item.transports.some((t) => t === 'usb' || t === 'nfc' || t === 'ble' || t === 'hybrid')
      ? 'cross-platform'
      : 'unknown';
  return {
    id: item.id,
    nickname: item.nickname?.trim() || 'Unnamed passkey',
    type,
    createdAt: formatTime(item.createdAt),
    lastUsedAt: formatTime(item.lastUsedAt),
  };
}

function parsePasskey(value: unknown): ServerPasskey {
  if (!value || typeof value !== 'object') throw new Error('Invalid passkey');
  const item = value as Record<string, unknown>;
  if (typeof item.id !== 'string' || (item.nickname !== null && typeof item.nickname !== 'string') ||
      !Array.isArray(item.transports) || !item.transports.every((t) => typeof t === 'string') ||
      typeof item.createdAt !== 'number' || !Number.isFinite(item.createdAt) ||
      (item.lastUsedAt !== null && (typeof item.lastUsedAt !== 'number' || !Number.isFinite(item.lastUsedAt)))) {
    throw new Error('Invalid passkey');
  }
  return {
    id: item.id,
    nickname: item.nickname,
    transports: item.transports as string[],
    createdAt: item.createdAt,
    lastUsedAt: item.lastUsedAt,
  };
}

async function call(slug: string, method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(tenantPathFor(slug, `/api/v1/dash${path}`), {
    method,
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data: unknown = await response.json().catch(() => null);
  const parsed = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  if (!response.ok || parsed.ok !== true) {
    const message = typeof parsed.error === 'string' && response.status < 500
      ? parsed.error
      : 'Something went wrong. Please try again.';
    throw new PasskeyApiError(message, response.status);
  }
  return parsed;
}

const inFlight = new Map<string, Promise<ServerPasskey[]>>();

export function fetchPasskeys(slug: string, tenantId: string, userId: string): Promise<ServerPasskey[]> {
  const scope = JSON.stringify([slug, tenantId, userId]);
  const existing = inFlight.get(scope);
  if (existing) return existing;
  const request = (async () => {
    const body = await call(slug, 'GET', '/passkeys');
    if (!Array.isArray(body.passkeys)) throw new Error('Invalid passkeys response');
    return body.passkeys.map(parsePasskey);
  })();
  inFlight.set(scope, request);
  void request.finally(() => { if (inFlight.get(scope) === request) inFlight.delete(scope); }).catch(() => {});
  return request;
}

export async function renamePasskey(slug: string, id: string, nickname: string): Promise<string> {
  const body = await call(slug, 'PATCH', `/passkeys/${encodeURIComponent(id)}`, { nickname });
  return typeof body.nickname === 'string' ? body.nickname : nickname;
}

export async function revokePasskey(slug: string, id: string): Promise<void> {
  await call(slug, 'DELETE', `/passkeys/${encodeURIComponent(id)}`);
}

function describeBrowserError(error: unknown): string {
  if (error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError')) {
    return 'The request was cancelled or timed out.';
  }
  if (error instanceof Error && error.name === 'InvalidStateError') {
    return 'This device is already registered as a passkey.';
  }
  return 'Could not complete the passkey prompt.';
}

// Step 1: prove possession of an existing passkey. Opens a 5 minute server-side window on the
// session. Returns its expiry as Unix milliseconds.
export async function confirmWithPasskey(slug: string): Promise<number> {
  const options = await call(slug, 'POST', '/passkeys/reauth/options', {});
  let assertion;
  try {
    assertion = await startAuthentication({
      optionsJSON: options.options as PublicKeyCredentialRequestOptionsJSON,
    });
  } catch (error) {
    throw new PasskeyApiError(describeBrowserError(error), 0);
  }
  const verified = await call(slug, 'POST', '/passkeys/reauth/verify', {
    challengeId: options.challengeId,
    response: assertion,
  });
  if (typeof verified.expiresAt !== 'number') throw new Error('Invalid response');
  return verified.expiresAt;
}

// Step 2: create and save the new passkey. Fails with 403 when the window has closed.
export async function registerPasskey(
  slug: string,
  nickname: string,
  onPhase?: (phase: 'create' | 'saving') => void,
): Promise<ServerPasskey> {
  onPhase?.('create');
  const options = await call(slug, 'POST', '/passkeys/register/options', {});
  let attestation;
  try {
    attestation = await startRegistration({
      optionsJSON: options.options as PublicKeyCredentialCreationOptionsJSON,
    });
  } catch (error) {
    throw new PasskeyApiError(describeBrowserError(error), 0);
  }
  onPhase?.('saving');
  const saved = await call(slug, 'POST', '/passkeys/register/verify', {
    challengeId: options.challengeId,
    nickname,
    response: attestation,
  });
  return parsePasskey(saved.passkey);
}
