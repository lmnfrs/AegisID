import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { performGlobalSsoLogout, resolveSafePostLogoutUri } from '../lib/logout';

export default function LogoutPage() {
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState<'signing_out' | 'done' | 'error'>('signing_out');
  const [redirectUrl, setRedirectUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const tenant = searchParams.get('tenant');
    const safeRedirect = resolveSafePostLogoutUri(searchParams.get('post_logout_redirect_uri'));

    async function runLogout() {
      try {
        await performGlobalSsoLogout(tenant);
        if (!active) return;

        setRedirectUrl(safeRedirect);
        setStatus('done');

        if (safeRedirect) {
          window.setTimeout(() => {
            if (active) {
              window.location.assign(safeRedirect);
            }
          }, 600);
        }
      } catch {
        if (active) setStatus('error');
      }
    }

    void runLogout();
    return () => {
      active = false;
    };
  }, [searchParams]);

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--space-6)',
        background: 'var(--bg)',
      }}
    >
      <div className="card stack" style={{ maxWidth: '440px', width: '100%', textAlign: 'center', alignItems: 'center' }}>
        {status === 'signing_out' && (
          <>
            <span className="spinner" />
            <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Signing out of AegisID...</h1>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
              Revoking your central SSO session across connected applications.
            </p>
          </>
        )}

        {status === 'done' && (
          <>
            <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Signed out</h1>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
              {redirectUrl
                ? 'Your AegisID SSO session has been revoked. Redirecting you back to the application...'
                : 'Your AegisID SSO session has been revoked. You will need to verify with your Passkey to sign in again.'}
            </p>
            {redirectUrl ? (
              <a href={redirectUrl} className="btn btn--primary" style={{ textDecoration: 'none' }}>
                Return to application now
              </a>
            ) : (
              <Link to="/" className="btn btn--primary" style={{ textDecoration: 'none' }}>
                Back to Sign in
              </Link>
            )}
          </>
        )}

        {status === 'error' && (
          <>
            <h1 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Unable to complete sign out</h1>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
              Could not reach the AegisID server to revoke your session. Please close your browser tabs or try again.
            </p>
            <Link to="/" className="btn btn--primary" style={{ textDecoration: 'none' }}>
              Return to AegisID
            </Link>
          </>
        )}
      </div>
    </div>
  );
}