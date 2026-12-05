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
}

export interface LoginPasskeyOptions {
  tenantSlug?: string;
}

// FLAG: DEMO FOR TEST. REPLACE THIS MOCK WITH REAL BACKEND API CALLS WHEN READY.
const USE_MOCK_WEBAUTHN = true;
const DEFAULT_TENANT_SLUG = 'hust-soict';
const TENANT_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/i;

function sanitizeTenantSlug(raw?: string | null): string | null {
  const cleaned = raw?.trim().toLowerCase();
  if (!cleaned || !TENANT_SLUG_PATTERN.test(cleaned)) return null;
  return cleaned;
}

function resolveTenantSlug(explicitSlug?: string): string {
  const fromArg = sanitizeTenantSlug(explicitSlug);
  if (fromArg) return fromArg;

  if (typeof window !== 'undefined') {
    const fromQuery = sanitizeTenantSlug(new URLSearchParams(window.location.search).get('tenant'));
    if (fromQuery) return fromQuery;

    const pathMatch = window.location.pathname.match(/^\/t\/([^/]+)/);
    const fromPath = sanitizeTenantSlug(pathMatch?.[1]);
    if (fromPath) return fromPath;
  }

  return DEFAULT_TENANT_SLUG;
}

function buildTenantAuthUrl(tenantSlug: string, endpoint: string): string {
  return `/t/${encodeURIComponent(tenantSlug)}/api/v1/auth/${endpoint}`;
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
    const username = opts?.username?.trim() || 'an.nv@soict.hust.local';
    const displayName = opts?.displayName?.trim() || username;

    try {
      setStatus('waiting');
      setErrorMessage(null);
      setErrorKind(null);

      let optionsJSON: PublicKeyCredentialCreationOptionsJSON;
      let challengeId: string | undefined;

      if (USE_MOCK_WEBAUTHN) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        optionsJSON = createMockRegistrationOptions({ tenantSlug, username, displayName });
      } else {
        const optionsRes = await fetch(buildTenantAuthUrl(tenantSlug, 'register/options'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            username: opts?.username?.trim() || undefined,
            displayName: opts?.displayName?.trim() || undefined,
          }),
        });
        if (!optionsRes.ok) throw new Error('Failed to fetch registration options from server.');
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
        const verifyRes = await fetch(buildTenantAuthUrl(tenantSlug, 'register/verify'), {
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
          setErrorMessage('Security error: domain name is not valid. Use http://localhost instead of 127.0.0.1.');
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

  const loginWithPasskey = async (
    usernameOrEmail?: string,
    opts?: LoginPasskeyOptions
  ): Promise<LoginResult | null> => {
    const trimmedUsername = usernameOrEmail?.trim();
    const tenantSlug = resolveTenantSlug(opts?.tenantSlug ?? defaultTenantSlug);

    if (retryAfterSeconds > 0) {
      return null;
    }

    try {
      setStatus('waiting');
      setErrorMessage(null);
      setErrorKind(null);

      let optionsJSON: PublicKeyCredentialRequestOptionsJSON;
      let challengeId: string | undefined;

      if (USE_MOCK_WEBAUTHN) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        optionsJSON = createMockAuthenticationOptions();
      } else {
        const optionsRes = await fetch(buildTenantAuthUrl(tenantSlug, 'login/options'), {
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
          if (body?.code === 'PENDING_ENROLLMENT') {
            setStatus('error');
            setErrorKind('not_activated');
            setErrorMessage(
              'Your account has not been activated yet. Please check your email for the first-time enrollment link.'
            );
            return null;
          }
          if (body?.code === 'ACCOUNT_DISABLED' || body?.code === 'USER_DISABLED') {
            setStatus('error');
            setErrorKind('disabled');
            setErrorMessage(
              'This account has been disabled by your Tenant Administrator. Please contact IT support.'
            );
            return null;
          }
          if (body?.code === 'TENANT_MISMATCH') {
            setStatus('error');
            setErrorKind('tenant_mismatch');
            setErrorMessage(
              `This account does not belong to tenant "${tenantSlug}". Please sign in with an authorized tenant account.`
            );
            return null;
          }
        }

        if (!optionsRes.ok) {
          throw new Error('Failed to fetch sign-in options from server.');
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

      if (USE_MOCK_WEBAUTHN) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        setStatus('success');
        return {
          ok: true,
          username: trimmedUsername || 'an.nv@soict.hust.local',
          tenantSlug,
        };
      }

      const verifyRes = await fetch(buildTenantAuthUrl(tenantSlug, 'login/verify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          challengeId,
          response: assertionResponse,
        }),
      });

      if (!verifyRes.ok) {
        throw new Error('Passkey verification failed. Please try again.');
      }

      const verified = (await verifyRes.json()) as { ok: boolean; username?: string };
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
            'Device verification was cancelled or timed out. Click Retry and complete verification on your device.'
          );
          return null;
        }
        if (err.name === 'SecurityError') {
          setErrorKind('security');
          setErrorMessage('Security error: Origin or RP ID mismatch. Always access via http://localhost.');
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