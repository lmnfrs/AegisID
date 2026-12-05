import { useEffect, useState } from 'react';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';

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

export interface RegisterPasskeyOptions {
  tenantSlug?: string;
  username?: string;
  displayName?: string;
  // Required once USE_MOCK_WEBAUTHN is false; single use.
  turnstileToken?: string;
}

export interface LoginPasskeyOptions {
  tenantSlug?: string;
}

// FLAG: DEMO FOR TEST. Registration is still mocked: enrollment and recovery need a username source
// and a server route that accepts the recovery token. Before flipping this to false, callers must
// render <Turnstile action="passkey_register"> and pass its token via opts.turnstileToken.
const USE_MOCK_WEBAUTHN = true;

// Sign-in calls the production routes under /t/:slug/api/v1/login (cookie session, no Turnstile).
export const USE_REAL_LOGIN = true;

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

function randomBase64Url(byteLength = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function createMockRegistrationOptions(params: {
  tenantSlug: string;
  username: string;
  displayName: string;
}): PublicKeyCredentialCreationOptionsJSON {
  return {
    challenge: randomBase64Url(32),
    rp: {
      name: `AegisID (${params.tenantSlug})`,
      id: window.location.hostname,
    },
    user: {
      id: randomBase64Url(16),
      name: params.username,
      displayName: params.displayName,
    },
    pubKeyCredParams: [
      { alg: -7, type: 'public-key' },
      { alg: -257, type: 'public-key' },
    ],
    timeout: 60000,
    attestation: 'none',
    excludeCredentials: [],
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'required',
    },
  };
}

function createMockAuthenticationOptions(): PublicKeyCredentialRequestOptionsJSON {
  return {
    challenge: randomBase64Url(32),
    rpId: window.location.hostname,
    allowCredentials: [],
    userVerification: 'required',
    timeout: 60000,
  };
}

export function usePasskeyAuth(defaultTenantSlug?: string) {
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

  const registerNewPasskey = async (nickname: string, opts?: RegisterPasskeyOptions) => {
    const tenantSlug = resolveTenantSlug(opts?.tenantSlug ?? defaultTenantSlug);
    const username = opts?.username?.trim() || 'Silverhand1234@gmail.com';
    const displayName = opts?.displayName?.trim() || username;
    const turnstileToken = opts?.turnstileToken;

    try {
      setStatus('waiting');
      setErrorMessage(null);
      setErrorKind(null);

      let optionsJSON: PublicKeyCredentialCreationOptionsJSON;
      let challengeId: string | undefined;

      if (USE_MOCK_WEBAUTHN) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        optionsJSON = createMockRegistrationOptions({
          tenantSlug: tenantSlug ?? 'demo',
          username,
          displayName,
        });
      } else {
        if (!turnstileToken) {
          setStatus('error');
          setErrorKind('generic');
          setErrorMessage('Bot check required');
          return false;
        }
        if (!tenantSlug) {
          setStatus('error');
          setErrorKind('generic');
          setErrorMessage('Open this page from your organization (/t/<slug>/...).');
          return false;
        }
        const optionsRes = await fetch(`/t/${encodeURIComponent(tenantSlug)}/api/v1/dev/auth/register/options`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ username, displayName }),
        });
        if (!optionsRes.ok) throw new Error('Failed to fetch registration options from server');
        const data = (await optionsRes.json()) as {
          challengeId?: string;
          options?: PublicKeyCredentialCreationOptionsJSON;
        } & Partial<PublicKeyCredentialCreationOptionsJSON>;
        challengeId = data.challengeId;
        optionsJSON = data.options ?? (data as PublicKeyCredentialCreationOptionsJSON);
      }

      const attestationResponse = await startRegistration({ optionsJSON });

      setStatus('verifying_server');

      if (USE_MOCK_WEBAUTHN) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      } else {
        const verifyRes = await fetch(`/t/${encodeURIComponent(tenantSlug ?? '')}/api/v1/dev/auth/register/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            challengeId,
            response: attestationResponse,
            nickname,
          }),
        });
        if (!verifyRes.ok) {
          throw new Error('Backend did not accept the attestation response. Please try again.');
        }
      }

      setStatus('success');
      return true;
    } catch (err: unknown) {
      setStatus('error');
      if (err instanceof Error) {
        if (err.name === 'NotAllowedError') {
          setErrorKind('cancelled');
          setErrorMessage('You cancelled the Passkey registration or your device does not support it.');
        } else if (err.name === 'InvalidStateError') {
          setErrorKind('generic');
          setErrorMessage('This device already has a registered Passkey.');
        } else if (err.name === 'SecurityError') {
          setErrorKind('security');
          setErrorMessage('Security error: domain name is not valid.');
        } else {
          setErrorKind('generic');
          setErrorMessage('WebAuthn error: ' + err.message);
        }
      } else {
        setErrorKind('generic');
        setErrorMessage('Cannot register Passkey. Please try again.');
      }
      return false;
    }
  };

  // A tenant slug is required when USE_REAL_LOGIN is true.
  const loginWithPasskey = async (
    usernameOrEmail?: string,
    opts?: LoginPasskeyOptions,
  ): Promise<LoginResult | null> => {
    const trimmedUsername = usernameOrEmail?.trim();
    const slug = resolveTenantSlug(opts?.tenantSlug ?? defaultTenantSlug);

    if (retryAfterSeconds > 0) {
      return null;
    }

    try {
      setStatus('waiting');
      setErrorMessage(null);
      setErrorKind(null);

      let optionsJSON: PublicKeyCredentialRequestOptionsJSON;
      let challengeId: string | undefined;

      if (!USE_REAL_LOGIN) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        optionsJSON = createMockAuthenticationOptions();
      } else {
        if (!slug) {
          setStatus('error');
          setErrorKind('generic');
          setErrorMessage('Open the sign-in link for your organization (/t/<slug>/login).');
          return null;
        }
        const base = `/t/${encodeURIComponent(slug)}/api/v1/login`;
        const optionsRes = await fetch(`${base}/options`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            username: trimmedUsername || undefined,
          }),
        });

        if (optionsRes.status === 429) {
          const retryHeader = Number(optionsRes.headers.get('Retry-After') ?? '30');
          const waitSec = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 30;
          setRetryAfterSeconds(waitSec);
          setStatus('error');
          setErrorKind('rate_limited');
          setErrorMessage(`Too many sign-in attempts. Please wait ${waitSec} seconds before retrying.`);
          return null;
        }

        if (optionsRes.status === 403) {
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
      }

      const assertionResponse = await startAuthentication({ optionsJSON });

      setStatus('verifying_server');

      if (!USE_REAL_LOGIN) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        setStatus('success');
        return {
          ok: true,
          username: trimmedUsername || 'Silverhand1234@gmail.com',
          tenantSlug: slug ?? 'demo',
        };
      }

      const verifyRes = await fetch(`/t/${encodeURIComponent(slug ?? '')}/api/v1/login/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          challengeId,
          response: assertionResponse,
        }),
      });

      if (!verifyRes.ok) {
        const body = (await verifyRes.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? 'Passkey verification failed. Please try again.');
      }

      const verified = (await verifyRes.json()) as { ok: boolean; username?: string };
      setStatus('success');
      return {
        ok: true,
        username: verified.username || trimmedUsername || 'user',
        tenantSlug: slug ?? '',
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
        setErrorMessage('WebAuthn error: ' + err.message);
        return null;
      }

      setErrorKind('generic');
      setErrorMessage('Unable to verify your Passkey. Please try again.');
      return null;
    }
  };

  return {
    status,
    errorMessage,
    errorKind,
    retryAfterSeconds,
    registerNewPasskey,
    loginWithPasskey,
    resetStatus,
  };
}