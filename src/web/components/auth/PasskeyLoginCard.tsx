import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button } from '../ui';
import { USE_REAL_LOGIN, usePasskeyAuth } from '../../hooks/usePasskeyAuth';
import type { AuthErrorKind } from '../../hooks/usePasskeyAuth';
import BiometricWaitingBox from './BiometricWaitingBox';
import Turnstile from '../Turnstile';
import type { TurnstileHandle } from '../Turnstile';
import { TURNSTILE_LOAD_ERROR } from '../../lib/turnstile';

const showDev = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV === 'true';

const SSO_SESSION_KEY = 'aegis_demo_sso_user';
const PENDING_AUTHORIZE_KEY = 'aegis_pending_authorize_query';
const DEFAULT_POST_LOGIN_ROUTE = '/dash/profile';
const MAX_RETURN_TARGET_LENGTH = 2048;

// Accepts only this tenant's Worker authorize endpoint as a post-login target. Anything else
// (other paths, protocol-relative or backslash tricks, control characters, overlong values) is dropped.
function safeReturnTarget(raw: string | null, slug: string | undefined): string | null {
  if (!slug || raw === null) return null;
  if (!raw.startsWith(`/t/${slug}/api/v1/oidc/authorize?`)) return null;
  if (raw.length > MAX_RETURN_TARGET_LENGTH) return null;
  // The fixed same-origin prefix above already rules out protocol-relative targets, and the query
  // may legitimately hold an unencoded redirect_uri containing "//".
  if (raw.includes('\\')) return null;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return raw;
}

interface LoginLocationState {
  enrollmentSuccess?: boolean;
  recoverySuccess?: boolean;
  returnToAuthorize?: boolean;
}

export default function PasskeyLoginCard({ slug }: { slug?: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = (location.state as LoginLocationState | null) ?? null;

  const {
    status,
    errorMessage,
    errorKind,
    retryAfterSeconds,
    loginWithPasskey,
  } = usePasskeyAuth();

  const [devErrorOverride, setDevErrorOverride] = useState<{
    kind: AuthErrorKind;
    message: string;
  } | null>(null);
  const [devCooldown, setDevCooldown] = useState(0);
  // Turnstile tokens are single use: cleared and re-issued after every sign-in attempt.
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [widgetError, setWidgetError] = useState<string | null>(null);
  const widget = useRef<TurnstileHandle>(null);

  useEffect(() => {
    if (devCooldown <= 0) return;
    const timerId = window.setInterval(() => {
      setDevCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [devCooldown]);

  const activeCooldown = Math.max(retryAfterSeconds, devCooldown);
  const activeErrorKind = devErrorOverride?.kind ?? errorKind;
  const activeErrorMessage = devErrorOverride?.message ?? widgetError ?? errorMessage;
  const isWaiting = status === 'waiting' || status === 'verifying_server';

  const completeLoginRedirect = (signedInUser: string) => {
    // The authorize target is a Worker route, so leave the SPA with a full page navigation.
    const target = safeReturnTarget(new URLSearchParams(location.search).get('return'), slug);
    if (target) {
      window.location.assign(target);
      return;
    }

    sessionStorage.setItem(SSO_SESSION_KEY, signedInUser);

    const pendingAuthorizeQuery = sessionStorage.getItem(PENDING_AUTHORIZE_KEY);
    if (pendingAuthorizeQuery) {
      sessionStorage.removeItem(PENDING_AUTHORIZE_KEY);
      navigate(`/authorize${pendingAuthorizeQuery}`, { replace: true });
      return;
    }

    navigate(DEFAULT_POST_LOGIN_ROUTE, { replace: true });
  };

  const handlePasskeyLogin = async () => {
    if (activeCooldown > 0) return;
    setDevErrorOverride(null);

    const token = turnstileToken ?? undefined;
    setTurnstileToken(null);
    setWidgetError(null);
    const result = await loginWithPasskey(undefined, token, slug);
    if (USE_REAL_LOGIN) widget.current?.reset();
    if (result?.ok) {
      completeLoginRedirect(result.username);
    }
  };

  const isWebAuthnSupported =
    typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined';

  return (
    <div className="stack">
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

      {locationState?.returnToAuthorize && (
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
        activeErrorKind !== 'rate_limited' && (
          <Alert variant="error" title="Sign-in failed">
            {activeErrorMessage}
          </Alert>
        )}

      {USE_REAL_LOGIN && (
        <Turnstile
          ref={widget}
          action="passkey_login"
          onToken={(token) => {
            setWidgetError(null);
            setTurnstileToken(token);
          }}
          onError={() => setWidgetError(TURNSTILE_LOAD_ERROR)}
          onExpired={() => setTurnstileToken(null)}
        />
      )}

      {isWaiting ? (
        <BiometricWaitingBox phase={status} />
      ) : (
        <Button
          type="button"
          variant="primary"
          isBlock
          disabled={
            !isWebAuthnSupported || activeCooldown > 0 || (USE_REAL_LOGIN && !turnstileToken)
          }
          onClick={handlePasskeyLogin}
        >
          {activeCooldown > 0
            ? `Please try again in ${activeCooldown}s`
            : activeErrorKind === 'cancelled'
              ? 'Retry with Passkey'
              : 'Continue with Passkey'}
        </Button>
      )}

      {/* RecoveryLinkFooter */}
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

      {/* Dev-only state tester */}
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
          <span style={{ fontWeight: 600 }}>[Dev Only] Simulate states:</span>
          <div className="row" style={{ gap: 'var(--space-2)' }}>
            <button
              type="button"
              className="btn"
              style={{ minHeight: '28px', padding: '0 8px', fontSize: '12px' }}
              onClick={() => completeLoginRedirect('Silverhand1234@gmail.com')}
            >
              Simulate SSO Login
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
              onClick={() =>
                setDevErrorOverride({
                  kind: 'not_activated',
                  message:
                    'Your account has not been activated yet. Please check your email for the first-time enrollment link.',
                })
              }
            >
              Not Activated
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
          </div>
        </div>
      )}
    </div>
  );
}