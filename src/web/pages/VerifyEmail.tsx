import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import RecoveryRestrictedShell from '../components/RecoveryRestrictedShell';
import BrandLogo from '../components/BrandLogo';
import { Alert, Button } from '../components/ui';

type VerifyStatus = 'idle' | 'loading' | 'success' | 'invalid' | 'rate_limited' | 'network_error';

// The emailed link carries the token in the fragment (#token=...), so it never reaches the
// server in a request line or in logs.
function readTokenFromHash(): string | null {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
  return token && token.trim() ? token.trim() : null;
}

export default function VerifyEmail() {
  const { slug } = useParams();
  // Read once on mount; the effect below clears the hash so the token does not linger in the URL.
  const [token] = useState<string | null>(readTokenFromHash);
  const [status, setStatus] = useState<VerifyStatus>('idle');
  const inFlight = useRef(false);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
  }, []);

  // Runs only from the button click. The token is single use, so it is never sent on mount.
  async function verify() {
    if (!slug || !token || inFlight.current) return;
    inFlight.current = true;
    setStatus('loading');
    try {
      const res = await fetch(`/t/${encodeURIComponent(slug)}/api/v1/email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (res.ok) {
        setStatus('success');
      } else if (res.status === 429) {
        setStatus('rate_limited');
      } else {
        setStatus('invalid');
      }
    } catch {
      setStatus('network_error');
    } finally {
      inFlight.current = false;
    }
  }

  if (!slug || !token) {
    return (
      <RecoveryRestrictedShell>
        <div className="card stack" style={{ maxWidth: '420px', width: '100%', margin: '0 auto', textAlign: 'center' }}>
          <BrandLogo />
          <h3>Verification failed</h3>
          <Alert variant="error">
            This verification link is incomplete. Open the link from your verification email.
          </Alert>
        </div>
      </RecoveryRestrictedShell>
    );
  }

  const canRetry = status === 'idle' || status === 'loading' || status === 'rate_limited' || status === 'network_error';

  return (
    <RecoveryRestrictedShell>
      <div className="card stack" style={{ maxWidth: '420px', width: '100%', margin: '0 auto', textAlign: 'center' }}>
        <BrandLogo />

        {status === 'success' ? (
          <>
            <h3>Email verified</h3>
            <Alert variant="success">
              Your email address is verified. Email recovery is now set up for your account.
            </Alert>
            <p>
              <Link to={`/t/${encodeURIComponent(slug)}/login`}>Back to login</Link>
            </p>
          </>
        ) : (
          <>
            <h3>Verify your email</h3>

            {status === 'invalid' && (
              <Alert variant="error">
                This link is invalid or has expired. Request a new verification email.
              </Alert>
            )}
            {status === 'rate_limited' && (
              <Alert variant="error">Too many attempts. Wait a few minutes and try again.</Alert>
            )}
            {status === 'network_error' && (
              <Alert variant="error">Network error. Check your connection and try again.</Alert>
            )}

            {canRetry && (
              <>
                <p>Confirm this address to finish setting up email recovery.</p>
                <Button
                  variant="primary"
                  isBlock
                  isLoading={status === 'loading'}
                  onClick={() => void verify()}
                >
                  Verify my email
                </Button>
              </>
            )}
          </>
        )}
      </div>
    </RecoveryRestrictedShell>
  );
}
