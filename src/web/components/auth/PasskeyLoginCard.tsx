import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button } from '../ui';
import { usePasskeyAuth } from '../../hooks/usePasskeyAuth';
import type { AuthErrorKind } from '../../hooks/usePasskeyAuth';
import {
  findMockTenant,
  getDefaultActiveUser,
  getMockUsersByTenant,
} from '../../lib/mockOidcData';
import type { MockUser } from '../../lib/mockOidcData';
import {
  isRecoverySessionActive,
  saveMockSsoSession,
  setRecoverySessionLock,
  takePendingAuthorizeUrl,
} from '../../lib/mockSession';
import BiometricWaitingBox from './BiometricWaitingBox';

const showDev = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV === 'true';
const DEFAULT_POST_LOGIN_ROUTE = '/dash/profile';

interface LoginLocationState {
  enrollmentSuccess?: boolean;
  recoverySuccess?: boolean;
  returnToAuthorize?: boolean;
  tenantMismatchMessage?: string;
}

export default function PasskeyLoginCard() {
  const navigate = useNavigate();
  const location = useLocation();
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const locationState = (location.state as LoginLocationState | null) ?? null;

  const effectiveSlug = slug || searchParams.get('tenant') || undefined;
  const tenant = findMockTenant(effectiveSlug);
  const tenantUsers = getMockUsersByTenant(effectiveSlug);
  const defaultUser = getDefaultActiveUser(effectiveSlug);

  const {
    status,
    errorMessage,
    errorKind,
    retryAfterSeconds,
    loginWithPasskey,
  } = usePasskeyAuth(effectiveSlug);

  const [selectedUserId, setSelectedUserId] = useState<string>(defaultUser.id);
  const [devErrorOverride, setDevErrorOverride] = useState<{
    kind: AuthErrorKind;
    message: string;
  } | null>(null);
  const [devCooldown, setDevCooldown] = useState(0);
  const [recoveryLockOn, setRecoveryLockOn] = useState<boolean>(() => isRecoverySessionActive());

  useEffect(() => {
    if (devCooldown <= 0) return;
    const timerId = window.setInterval(() => {
      setDevCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [devCooldown]);

  const activeUser: MockUser =
    tenantUsers.find((u) => u.id === selectedUserId) ?? defaultUser;

  const activeCooldown = Math.max(retryAfterSeconds, devCooldown);
  const activeErrorKind = devErrorOverride?.kind ?? errorKind;
  const activeErrorMessage = devErrorOverride?.message ?? errorMessage;
  const isWaiting = status === 'waiting' || status === 'verifying_server';

  const attemptUserSignIn = (user: MockUser) => {
    if (effectiveSlug && user.tenantSlug !== effectiveSlug) {
      setDevErrorOverride({
        kind: 'tenant_mismatch',
        message: `Account ${user.email} belongs to "${user.tenantSlug}", not "${effectiveSlug}".`,
      });
      return;
    }
    if (user.status === 'PENDING_ENROLLMENT') {
      setDevErrorOverride({
        kind: 'not_activated',
        message: `Account ${user.email} is PENDING_ENROLLMENT. Complete first-time enrollment via your email magic link before signing in.`,
      });
      return;
    }
    if (user.disabled) {
      setDevErrorOverride({
        kind: 'disabled',
        message: `Account ${user.email} has been disabled by your Tenant Administrator.`,
      });
      return;
    }

    saveMockSsoSession(user);
    setRecoveryLockOn(false);

    const pendingAuthorizeUrl = takePendingAuthorizeUrl();
    if (pendingAuthorizeUrl) {
      navigate(pendingAuthorizeUrl, { replace: true });
      return;
    }
    navigate(DEFAULT_POST_LOGIN_ROUTE, { replace: true });
  };

  const handlePasskeyLogin = async () => {
    if (activeCooldown > 0) return;
    setDevErrorOverride(null);

    const result = await loginWithPasskey(undefined, { tenantSlug: effectiveSlug });
    if (result?.ok) {
      attemptUserSignIn(activeUser);
    }
  };

  const handleToggleRecoveryFlag = () => {
    const next = !recoveryLockOn;
    setRecoverySessionLock(next);
    setRecoveryLockOn(next);
  };

  const isWebAuthnSupported =
    typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined';

  return (
    <div className="stack">
      {tenant && (
        <div
          style={{
            padding: 'var(--space-2) var(--space-3)',
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            background: 'var(--bg)',
            fontSize: '13px',
            textAlign: 'center',
          }}
        >
          Organization: <strong>{tenant.name}</strong>{' '}
          <code style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--fg-muted)' }}>
            ({tenant.slug})
          </code>
        </div>
      )}

      {!isWebAuthnSupported && (
        <Alert variant="error" title="Browser not supported">
          This browser does not support WebAuthn Passkeys, or the page is not served over HTTPS / localhost.
        </Alert>
      )}

      {locationState?.enrollmentSuccess && (
        <Alert variant="success" title="Account activated">
          Your Passkey and TOTP recovery setup is complete. Sign in with your new Passkey below.
        </Alert>
      )}

      {locationState?.recoverySuccess && (
        <Alert variant="success" title="Recovery complete">
          Your recovery session has closed. Sign in again using your newly registered Passkey.
        </Alert>
      )}

      {locationState?.tenantMismatchMessage && (
        <Alert variant="warning" title="Organization switch required">
          {locationState.tenantMismatchMessage}
        </Alert>
      )}

      {locationState?.returnToAuthorize && !locationState?.tenantMismatchMessage && (
        <Alert variant="info" title="Sign-in required">
          Authenticate with your Passkey to continue authorizing the requesting application.
        </Alert>
      )}

      {activeErrorMessage && activeErrorKind === 'cancelled' && (
        <Alert variant="warning" title="Verification cancelled">
          {activeErrorMessage}
        </Alert>
      )}

      {activeErrorMessage && activeErrorKind === 'not_activated' && (
        <Alert variant="warning" title="Account not activated">
          {activeErrorMessage}
        </Alert>
      )}

      {activeErrorMessage && activeErrorKind === 'disabled' && (
        <Alert variant="error" title="Account disabled">
          {activeErrorMessage}
        </Alert>
      )}

      {activeErrorMessage && activeErrorKind === 'tenant_mismatch' && (
        <Alert variant="error" title="Organization mismatch">
          {activeErrorMessage}
        </Alert>
      )}

      {activeErrorMessage && activeErrorKind === 'rate_limited' && (
        <Alert variant="error" title="Too many requests">
          {activeCooldown > 0
            ? `Too many sign-in attempts. Please wait ${activeCooldown}s before trying again.`
            : activeErrorMessage}
        </Alert>
      )}

      {activeErrorMessage &&
        activeErrorKind !== 'cancelled' &&
        activeErrorKind !== 'not_activated' &&
        activeErrorKind !== 'disabled' &&
        activeErrorKind !== 'tenant_mismatch' &&
        activeErrorKind !== 'rate_limited' && (
          <Alert variant="error" title="Sign-in failed">
            {activeErrorMessage}
          </Alert>
        )}

      {isWaiting ? (
        <BiometricWaitingBox phase={status} />
      ) : (
        <Button
          type="button"
          variant="primary"
          isBlock
          disabled={!isWebAuthnSupported || activeCooldown > 0}
          onClick={handlePasskeyLogin}
        >
          {activeCooldown > 0
            ? `Please try again in ${activeCooldown}s`
            : activeErrorKind === 'cancelled'
              ? 'Retry with Passkey'
              : 'Continue with Passkey'}
        </Button>
      )}

      <div
        style={{
          borderTop: '1px solid var(--border)',
          paddingTop: 'var(--space-4)',
          textAlign: 'center',
          fontSize: '14px',
          color: 'var(--fg-muted)',
        }}
      >
        <span>Can&apos;t sign in? </span>
        <Link to="/recovery" style={{ color: 'var(--accent)', fontWeight: 600 }}>
          Recover your account
        </Link>
      </div>

      {showDev && (
        <div
          style={{
            borderTop: '1px dashed var(--border)',
            paddingTop: 'var(--space-3)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-2)',
            fontSize: '12px',
            color: 'var(--fg-muted)',
          }}
        >
          <span style={{ fontWeight: 600 }}>
            [Dev Only] Temp test user ({effectiveSlug ?? 'all tenants'}):
          </span>

          <select
            className="input"
            style={{ minHeight: '34px', fontSize: '12px' }}
            value={activeUser.id}
            onChange={(e) => {
              setSelectedUserId(e.target.value);
              setDevErrorOverride(null);
            }}
          >
            {tenantUsers.map((u) => {
              const tag = u.disabled
                ? 'DISABLED'
                : u.status === 'PENDING_ENROLLMENT'
                  ? 'PENDING'
                  : u.role;
              return (
                <option key={u.id} value={u.id}>
                  {u.email} [{tag}] ({u.tenantSlug})
                </option>
              );
            })}
          </select>

          <div className="row" style={{ gap: 'var(--space-2)' }}>
            <button
              type="button"
              className="btn"
              style={{ minHeight: '28px', padding: '0 8px', fontSize: '12px' }}
              onClick={() => attemptUserSignIn(activeUser)}
            >
              Simulate Passkey Login
            </button>
            <button
              type="button"
              className="btn"
              style={{ minHeight: '28px', padding: '0 8px', fontSize: '12px' }}
              onClick={() =>
                setDevErrorOverride({
                  kind: 'cancelled',
                  message:
                    'Device verification was cancelled or timed out. Click Retry and complete verification on your device.',
                })
              }
            >
              NotAllowedError
            </button>
            <button
              type="button"
              className="btn"
              style={{ minHeight: '28px', padding: '0 8px', fontSize: '12px' }}
              onClick={() => {
                setDevCooldown(15);
                setDevErrorOverride({
                  kind: 'rate_limited',
                  message: 'Too many sign-in attempts. Please wait before retrying.',
                });
              }}
            >
              429 Limit
            </button>
            <button
              type="button"
              className="btn"
              style={{
                minHeight: '28px',
                padding: '0 8px',
                fontSize: '12px',
                borderColor: recoveryLockOn ? 'var(--warning)' : undefined,
              }}
              onClick={handleToggleRecoveryFlag}
            >
              Recovery Lock: {recoveryLockOn ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}