import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import RecoveryRestrictedShell from '../components/RecoveryRestrictedShell';
import BrandLogo from '../components/BrandLogo';
import Turnstile from '../components/Turnstile';
import type { TurnstileHandle } from '../components/Turnstile';
import { Alert } from '../components/ui';
import { TURNSTILE_LOAD_ERROR } from '../lib/turnstile';

type VerifyOutcome = 'success' | 'invalid' | 'ratelimited' | 'network' | 'botcheck';
type VerifyStatus = 'loading' | VerifyOutcome;

// The emailed link carries the token in the fragment (#token=...), so it never reaches the server in a request line or in logs.
function readTokenFromHash(): string | null {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
  return token && token.trim() ? token.trim() : null;
}

// The link token is single use. The request is started by the first Turnstile token and shared per link token:
// once an entry exists it is never replaced, so a token is never sent twice within one page load, even when
// StrictMode or a widget reset produces another Turnstile token.
const inflight = new Map<string, Promise<VerifyOutcome>>();

async function postVerify(slug: string, token: string, turnstileToken: string): Promise<VerifyOutcome> {
  try {
    const res = await fetch(`/t/${encodeURIComponent(slug)}/api/v1/email/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-turnstile-response': turnstileToken },
      body: JSON.stringify({ token }),
    });
    if (res.ok) return 'success';
    if (res.status === 429) return 'ratelimited';
    if (res.status === 403) return 'botcheck';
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
  const [widgetFailed, setWidgetFailed] = useState(false);
  const turnstileRef = useRef<TurnstileHandle>(null);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
  }, []);

  const handleToken = (turnstileToken: string) => {
    if (!slug || !token || inflight.has(token)) return;
    const outcome = postVerify(slug, token, turnstileToken);
    inflight.set(token, outcome);
    void outcome.then((result) => {
      // Tokens are single use: reset the widget after the request, then show the outcome (which unmounts it).
      turnstileRef.current?.reset();
      setStatus(result);
    });
  };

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

            {status === 'loading' && (
              <>
                <Turnstile
                  ref={turnstileRef}
                  action="email_verify"
                  onToken={handleToken}
                  onError={() => setWidgetFailed(true)}
                />
                {widgetFailed && <Alert variant="error">{TURNSTILE_LOAD_ERROR}</Alert>}
              </>
            )}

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
            {status === 'botcheck' && (
              <Alert variant="error">
                Bot check failed. Reload the page and try again. If it still fails, open the link from your
                verification email again.
              </Alert>
            )}
          </>
        )}
      </div>
    </RecoveryRestrictedShell>
  );
}
