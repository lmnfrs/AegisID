import { useEffect, useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { isValidSlug } from '../lib/knownTenants';

export type BiometricStatus = 'idle' | 'waiting' | 'verifying_server' | 'success' | 'error';

export type AuthErrorKind =
  | 'cancelled'
  | 'not_activated'
  | 'disabled'
  | 'tenant_mismatch'
  | 'rate_limited'
  | 'security'
  | 'generic'
  | null;

export interface LoginResult {
  ok: boolean;
  username: string;
  tenantSlug: string;
}

export interface LoginPasskeyOptions {
  tenantSlug?: string;
}

export interface PasskeyAuthOptions {
  // Tenant-neutral sign-in (ADR 0014): the server finds the tenant from the passkey, so no slug is sent.
  // Explicit on purpose: a missing slug alone never switches to this mode.
  neutral?: boolean;
}

export const NEUTRAL_SIGN_IN_FAILED = "Sign-in failed. Try another passkey, or use your organization's sign-in link.";

const NEUTRAL_LOGIN_BASE = '/api/v1/login';
const TENANT_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;

function sanitizeTenantSlug(raw?: string | null): string | null {
  const cleaned = raw?.trim().toLowerCase();
  if (!cleaned || !TENANT_SLUG_PATTERN.test(cleaned)) return null;
  return cleaned;
}

// Explicit argument wins, then the hook default, then the /t/:slug segment of the current URL.
// There is no fallback tenant: real sign-in needs a known tenant.
function resolveTenantSlug(explicitSlug?: string): string | null {
  const fromArg = sanitizeTenantSlug(explicitSlug);
  if (fromArg) return fromArg;
  if (typeof window !== 'undefined') {
    const pathMatch = window.location.pathname.match(/^\/t\/([^/]+)/);
    return sanitizeTenantSlug(pathMatch?.[1]);
  }
  return null;
}

export function usePasskeyAuth(defaultTenantSlug?: string, hookOptions?: PasskeyAuthOptions) {
  const neutral = hookOptions?.neutral === true;
  const [status, setStatus] = useState<BiometricStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<AuthErrorKind>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0);

  useEffect(() => {
    if (retryAfterSeconds <= 0) return;

    const timerId = window.setInterval(() => {
      setRetryAfterSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [retryAfterSeconds]);

  const resetStatus = () => {
    setStatus('idle');
    setErrorMessage(null);
    setErrorKind(null);
  };

  // Shared 429 handling for both sign-in routes. Retry-After is in seconds, 30 when missing.
  const applyRateLimit = (res: Response) => {
    const retryHeader = Number(res.headers.get('Retry-After') ?? '30');
    const waitSec = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 30;
    setRetryAfterSeconds(waitSec);
    setStatus('error');
    setErrorKind('rate_limited');
    setErrorMessage(`Too many sign-in attempts. Please wait ${waitSec} seconds before retrying.`);
  };

  // A tenant slug is required for tenant sign-in. Neutral sign-in never sends one.
  const loginWithPasskey = async (
    usernameOrEmail?: string,
    opts?: LoginPasskeyOptions,
  ): Promise<LoginResult | null> => {
    const trimmedUsername = usernameOrEmail?.trim();
    const slug = neutral ? null : resolveTenantSlug(opts?.tenantSlug ?? defaultTenantSlug);
    const loginBase = neutral
      ? NEUTRAL_LOGIN_BASE
      : slug
        ? `/t/${encodeURIComponent(slug)}/api/v1/login`
        : null;

    if (retryAfterSeconds > 0) {
      return null;
    }

    try {
      setStatus('waiting');
      setErrorMessage(null);
      setErrorKind(null);

      let optionsJSON: PublicKeyCredentialRequestOptionsJSON;
      let challengeId: string | undefined;

      if (!loginBase) {
        setStatus('error');
        setErrorKind('generic');
        setErrorMessage('Open the sign-in link for your organization (/t/<slug>/login).');
        return null;
      }
      const optionsRes = await fetch(`${loginBase}/options`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(neutral ? {} : { username: trimmedUsername || undefined }),
      });

      if (optionsRes.status === 429) {
        applyRateLimit(optionsRes);
        return null;
      }

      if (optionsRes.status === 403 && !neutral) {
        const body = (await optionsRes.json().catch(() => null)) as { code?: string; error?: string } | null;
        setStatus('error');
        if (body?.code === 'PENDING_ENROLLMENT') {
          setErrorKind('not_activated');
          setErrorMessage(
            'Your account has not been activated yet. Please check your email for the first-time enrollment link.',
          );
        } else if (body?.code === 'ACCOUNT_DISABLED' || body?.code === 'USER_DISABLED') {
          setErrorKind('disabled');
          setErrorMessage(
            'This account has been disabled by your Tenant Administrator. Please contact IT support.',
          );
        } else if (body?.code === 'TENANT_MISMATCH') {
          setErrorKind('tenant_mismatch');
          setErrorMessage(
            `This account does not belong to tenant "${slug}". Please sign in with an authorized tenant account.`,
          );
        } else {
          setErrorKind('generic');
          setErrorMessage(body?.error ?? 'Sign-in is not allowed for this account.');
        }
        return null;
      }

      if (!optionsRes.ok) {
        const body = (await optionsRes.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? 'Failed to fetch sign-in options from server.');
      }

      const data = (await optionsRes.json()) as {
        challengeId?: string;
        options?: PublicKeyCredentialRequestOptionsJSON;
      } & Partial<PublicKeyCredentialRequestOptionsJSON>;
      challengeId = data.challengeId;
      optionsJSON = data.options ?? (data as PublicKeyCredentialRequestOptionsJSON);

      const assertionResponse = await startAuthentication({ optionsJSON });

      setStatus('verifying_server');

      const verifyRes = await fetch(`${loginBase}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          challengeId,
          response: assertionResponse,
        }),
      });

      if (neutral && verifyRes.status === 429) {
        applyRateLimit(verifyRes);
        return null;
      }

      if (verifyRes.status === 403) {
        const denied = (await verifyRes.clone().json().catch(() => null)) as { code?: string; error?: string } | null;
        if (denied?.code === 'ACCOUNT_DISABLED') {
          setStatus('error');
          setErrorKind('disabled');
          setErrorMessage(
            neutral && denied.error
              ? denied.error
              : 'This account has been disabled by your Tenant Administrator. Please contact IT support.',
          );
          return null;
        }
      }

      if (!verifyRes.ok) {
        const body = (await verifyRes.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? 'Passkey verification failed. Please try again.');
      }

      const verified = (await verifyRes.json()) as { ok: boolean; username?: string; slug?: string };
      // Neutral sign-in takes the tenant from the server's answer, which must match the usual slug rule.
      const tenantSlug = neutral ? verified.slug : slug;
      if (!isValidSlug(tenantSlug)) {
        throw new Error('Sign-in response did not include a valid tenant.');
      }
      setStatus('success');
      return {
        ok: true,
        username: verified.username || trimmedUsername || 'user',
        tenantSlug,
      };
    } catch (err: unknown) {
      setStatus('error');
      if (err instanceof Error) {
        if (err.name === 'NotAllowedError') {
          setErrorKind('cancelled');
          setErrorMessage(
            'Device verification was cancelled or timed out. Click Retry and complete verification on your device.',
          );
          return null;
        }
        if (err.name === 'SecurityError') {
          setErrorKind('security');
          setErrorMessage('Security error: Origin or RP ID mismatch.');
          return null;
        }
        setErrorKind('generic');
        setErrorMessage(neutral ? NEUTRAL_SIGN_IN_FAILED : 'WebAuthn error: ' + err.message);
        return null;
      }

      setErrorKind('generic');
      setErrorMessage(neutral ? NEUTRAL_SIGN_IN_FAILED : 'Unable to verify your Passkey. Please try again.');
      return null;
    }
  };

  return {
    status,
    errorMessage,
    errorKind,
    retryAfterSeconds,
    loginWithPasskey,
    resetStatus,
  };
}
