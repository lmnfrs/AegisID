import { useNavigate } from 'react-router-dom';
import AuthCardShell from '../components/AuthCardShell';
import BiometricWaitingBox from '../components/auth/BiometricWaitingBox';
import { Alert, Button } from '../components/ui';
import { usePasskeyAuth } from '../hooks/usePasskeyAuth';
import { tenantPathFor } from '../lib/tenantPath';

// Tenant-neutral sign-in (ADR 0014). The passkey picks the tenant; this page never takes a slug and
// ignores any `return` parameter. On success it opens that tenant's profile.
export default function NeutralLogin() {
  const navigate = useNavigate();
  const { status, errorMessage, errorKind, retryAfterSeconds, loginWithPasskey } = usePasskeyAuth(undefined, {
    neutral: true,
  });

  const isWebAuthnSupported =
    typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined';
  const isWaiting = status === 'waiting' || status === 'verifying_server';

  const handleSignIn = async () => {
    if (retryAfterSeconds > 0) return;

    const result = await loginWithPasskey();
    if (result?.ok) {
      navigate(tenantPathFor(result.tenantSlug, '/dash/profile'), { replace: true });
    }
  };

  return (
    <AuthCardShell
      title="Sign in with Passkey"
      subtitle="Passwordless sign-in using your device biometrics or security key."
    >
      <div className="stack">
        {!isWebAuthnSupported && (
          <Alert variant="error" title="Browser not supported">
            This browser does not support WebAuthn Passkeys, or the page is not served over HTTPS / localhost.
          </Alert>
        )}

        {errorMessage && errorKind === 'cancelled' && (
          <Alert variant="warning" title="Verification cancelled">
            {errorMessage}
          </Alert>
        )}

        {errorMessage && errorKind === 'rate_limited' && (
          <Alert variant="error" title="Too many requests">
            {retryAfterSeconds > 0
              ? `Too many sign-in attempts. Please wait ${retryAfterSeconds}s before trying again.`
              : errorMessage}
          </Alert>
        )}

        {errorMessage && errorKind === 'disabled' && (
          <Alert variant="error" title="Account disabled">
            {errorMessage}
          </Alert>
        )}

        {errorMessage && errorKind !== 'cancelled' && errorKind !== 'rate_limited' && errorKind !== 'disabled' && (
          <Alert variant="error" title="Sign-in failed">
            {errorMessage}
          </Alert>
        )}

        {isWaiting ? (
          <BiometricWaitingBox phase={status} />
        ) : (
          <Button
            type="button"
            variant="primary"
            isBlock
            disabled={!isWebAuthnSupported || retryAfterSeconds > 0}
            onClick={handleSignIn}
          >
            {retryAfterSeconds > 0
              ? `Please try again in ${retryAfterSeconds}s`
              : errorKind === 'cancelled'
                ? 'Retry with Passkey'
                : 'Continue with Passkey'}
          </Button>
        )}

        <p
          style={{
            borderTop: '1px solid var(--border)',
            paddingTop: 'var(--space-4)',
            textAlign: 'center',
            fontSize: '14px',
            color: 'var(--fg-muted)',
            margin: 0,
          }}
        >
          Lost your passkey? Open your organization&apos;s own sign-in link and choose &quot;Recover your account&quot;,
          or contact your administrator.
        </p>
      </div>
    </AuthCardShell>
  );
}
