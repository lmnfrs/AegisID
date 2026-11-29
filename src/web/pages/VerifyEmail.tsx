import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import RecoveryRestrictedShell from '../components/RecoveryRestrictedShell';
import BrandLogo from '../components/BrandLogo';
import { Alert } from '../components/ui';

type VerifyOutcome = 'success' | 'invalid' | 'ratelimited' | 'network';
type VerifyStatus = 'loading' | VerifyOutcome;

// The emailed link carries the token in the fragment (#token=...), so it never reaches the server in a request line or in logs.
function readTokenFromHash(): string | null {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
  return token && token.trim() ? token.trim() : null;
}

// The token is single use. StrictMode mounts, cleans up and re-mounts effects in development, so the
// request is shared per token: the second effect run awaits the same promise instead of posting again.
// Entries are never removed, so a token is never sent twice within one page load.
const inflight = new Map<string, Promise<VerifyOutcome>>();

async function postVerify(slug: string, token: string): Promise<VerifyOutcome> {
  try {
    const res = await fetch(`/t/${encodeURIComponent(slug)}/api/v1/email/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    if (res.ok) return 'success';
    if (res.status === 429) return 'ratelimited';
    return 'invalid';
  } catch {
    return 'network';
  }
}

export default function VerifyEmail() {
  const { slug } = useParams();
  // Read once on mount; the effect below clears the hash so the token does not linger in the URL.
  const [token] = useState<string | null>(readTokenFromHash);
  const [status, setStatus] = useState<VerifyStatus>('loading');

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
  }, []);

  useEffect(() => {
    if (!slug || !token) return;

    let ignore = false;
    let outcome = inflight.get(token);
    if (!outcome) {
      outcome = postVerify(slug, token);
      inflight.set(token, outcome);
    }
    void outcome.then((result) => {
      if (!ignore) setStatus(result);
    });

    return () => {
      ignore = true;
    };
  }, [slug, token]);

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
            <h3>{status === 'loading' ? 'Verifying your email...' : 'Verify your email'}</h3>

            {status === 'invalid' && (
              <Alert variant="error">
                This link is invalid or has expired. Request a new verification email.
              </Alert>
            )}
            {status === 'ratelimited' && (
              <Alert variant="error">
                Too many attempts. Wait a few minutes, then open the link from your verification email again.
              </Alert>
            )}
            {status === 'network' && (
              <Alert variant="error">
                Network error. Open the link from your verification email again.
              </Alert>
            )}
          </>
        )}
      </div>
    </RecoveryRestrictedShell>
  );
}
