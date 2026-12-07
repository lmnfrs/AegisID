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

export type RegisterPhase = 'reauth' | 'create' | 'saving';

// Step-up flow: prove possession of an existing passkey, then create and save the new one.
export async function registerPasskey(
  slug: string,
  nickname: string,
  onPhase?: (phase: RegisterPhase) => void,
): Promise<ServerPasskey> {
  onPhase?.('reauth');
  const reauthOptions = await call(slug, 'POST', '/passkeys/reauth/options', {});
  let assertion;
  try {
    assertion = await startAuthentication({
      optionsJSON: reauthOptions.options as PublicKeyCredentialRequestOptionsJSON,
    });
  } catch (error) {
    throw new PasskeyApiError(describeBrowserError(error), 0);
  }

  const registerOptions = await call(slug, 'POST', '/passkeys/register/options', {
    reauth: { challengeId: reauthOptions.challengeId, response: assertion },
  });

  onPhase?.('create');
  let attestation;
  try {
    attestation = await startRegistration({
      optionsJSON: registerOptions.options as PublicKeyCredentialCreationOptionsJSON,
    });
  } catch (error) {
    throw new PasskeyApiError(describeBrowserError(error), 0);
  }

  onPhase?.('saving');
  const saved = await call(slug, 'POST', '/passkeys/register/verify', {
    challengeId: registerOptions.challengeId,
    nickname,
    response: attestation,
  });
  return parsePasskey(saved.passkey);
}
