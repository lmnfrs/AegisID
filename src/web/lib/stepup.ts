import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { PasskeyApiError, call, describeBrowserError } from './passkeys';
import { tenantPathFor } from './tenantPath';

const MAX_NEXT_LENGTH = 512;

// Only this tenant's signed-in pages may be a step-up target. Anything else (other tenants, other
// origins, backslashes, dot segments, control characters, overlong values) is dropped.
export function safeNext(raw: string | null, slug: string): string | null {
  if (raw === null || raw.length > MAX_NEXT_LENGTH) return null;
  if (!raw.startsWith(`/t/${slug}/dash/`)) return null;
  if (raw.includes('\\') || raw.split('/').includes('..')) return null;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return raw;
}

export function stepUpPath(slug: string, next: string): string {
  return `${tenantPathFor(slug, '/stepup')}?next=${encodeURIComponent(next)}`;
}

// Expiry of the open step-up window as Unix milliseconds, or null when it is closed. The server
// enforces the window on every sensitive call; this only lets a page choose where to send the user.
export async function getStepUpExpiry(slug: string): Promise<number | null> {
  const body = await call(slug, 'GET', '/stepup');
  return body.open === true && typeof body.expiresAt === 'number' ? body.expiresAt : null;
}

// Proves possession of an existing passkey and opens the 5 minute window. Returns its expiry.
export async function confirmWithPasskey(slug: string): Promise<number> {
  const options = await call(slug, 'POST', '/stepup/options', {});
  let assertion;
  try {
    assertion = await startAuthentication({
      optionsJSON: options.options as PublicKeyCredentialRequestOptionsJSON,
    });
  } catch (error) {
    throw new PasskeyApiError(describeBrowserError(error), 0);
  }
  const verified = await call(slug, 'POST', '/stepup/verify', {
    challengeId: options.challengeId,
    response: assertion,
  });
  if (typeof verified.expiresAt !== 'number') throw new Error('Invalid response');
  return verified.expiresAt;
}
