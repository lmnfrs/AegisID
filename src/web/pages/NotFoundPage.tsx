import { Link, useLocation, useNavigate } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { getSessionScope } from '../lib/sessionScope';
import { ICONS } from '../lib/icons';
import { slugFromPathname, tenantPathFor } from '../lib/tenantPath';

export default function NotFoundPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const isRecoverySession = getSessionScope() === 'RECOVERY';
  const slug = slugFromPathname(location.pathname);

  const handleGoBack = () => {    
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate(isRecoverySession ? tenantPathFor(slug, '/recovery') : '/', { replace: true });
    }
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--space-6)',
        background: 'var(--bg)',
      }}
    >
      <section
        className="card stack"
        aria-labelledby="not-found-title"
        style={{
          maxWidth: '480px',
          width: '100%',
          textAlign: 'center',
          alignItems: 'center',
          marginBottom: 0,
        }}
      >
        <div
          style={{
            width: '56px',
            height: '56px',
            borderRadius: '50%',
            background: 'var(--info-bg)',
            color: 'var(--info)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '24px',
          }}
          aria-hidden="true"
        >
          <FontAwesomeIcon icon={ICONS.recoveryRequest} />
        </div>

        <span className="badge" style={{ fontFamily: 'var(--mono)', fontWeight: 700 }}>
          HTTP 404
        </span>

        <h1 id="not-found-title" style={{ fontSize: '22px', fontWeight: 700, margin: 0 }}>
          Page Not Found
        </h1>

        <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)', lineHeight: 1.5 }}>
          The page{' '}
          <code
            style={{
              fontFamily: 'var(--mono)',
              fontSize: '13px',
              padding: '2px 6px',
              borderRadius: '4px',
              background: 'var(--bg)',
              border: '1px solid var(--border)',
              color: 'var(--fg)',
              wordBreak: 'break-all',
            }}
          >
            {location.pathname}
          </code>{' '}
          does not exist or has been moved.
        </p>

        <div
          className="row"
          style={{
            gap: 'var(--space-3)',
            marginTop: 'var(--space-2)',
            justifyContent: 'center',
            flexWrap: 'wrap',
          }}
        >
          <button type="button" className="btn" onClick={handleGoBack}>
            <FontAwesomeIcon icon={ICONS.arrowLeft} />
            <span>Go Back</span>
          </button>

          {isRecoverySession ? (
            <Link to={tenantPathFor(slug, '/recovery')} className="btn btn--primary" style={{ textDecoration: 'none' }}>
              Return to Recovery
            </Link>
          ) : (
            <Link to={tenantPathFor(slug, '/dash/profile')} className="btn btn--primary" style={{ textDecoration: 'none' }}>
              Go to User Portal
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}