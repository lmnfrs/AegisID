import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import AuthCardShell from '../components/AuthCardShell';
import BiometricWaitingBox from '../components/auth/BiometricWaitingBox';
import { Alert, Button } from '../components/ui';
import { useSessionMe } from '../context/sessionMe';
import { confirmWithPasskey, safeNext } from '../lib/stepup';
import { tenantPathFor } from '../lib/tenantPath';

// Re-confirmation screen for sensitive actions. It opens a short step-up window on the existing
// session (server side); it never signs the user in again. Sits inside RequireSession.
export default function StepUp() {
  const { slug = '' } = useParams();
  const me = useSessionMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isWebAuthnSupported =
    typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined';

  const handleConfirm = async () => {
    if (waiting) return;
    setWaiting(true);
    setError(null);
    try {
      await confirmWithPasskey(slug);
      const next = safeNext(params.get('next'), slug) ?? tenantPathFor(slug, '/dash/profile');
      navigate(next, { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not confirm.');
      setWaiting(false);
    }
  };

  return (
    <AuthCardShell
      title="Confirm it is you"
      subtitle="This action needs a recent passkey check. Use a passkey you already have."
      tenantSlug={slug}
    >
      <div className="stack">
        {!isWebAuthnSupported && (
          <Alert variant="error" title="Browser not supported">
            This browser does not support WebAuthn Passkeys, or the page is not served over HTTPS / localhost.
          </Alert>
        )}
        <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)', textAlign: 'center' }}>
          Signed in as <b>{me.username}</b>
        </p>
        {error && <Alert variant="error" title="Confirmation failed">{error}</Alert>}
        {waiting ? (
          <BiometricWaitingBox phase="waiting" />
        ) : (
          <Button type="button" variant="primary" isBlock disabled={!isWebAuthnSupported} onClick={() => void handleConfirm()}>
            {error ? 'Try again' : 'Continue with Passkey'}
          </Button>
        )}
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 'var(--space-4)', textAlign: 'center', fontSize: '14px' }}>
          <button type="button" className="link-btn" disabled={waiting} onClick={() => navigate(tenantPathFor(slug, '/dash/profile'), { replace: true })}>
            Cancel
          </button>
        </div>
      </div>
    </AuthCardShell>
  );
}
