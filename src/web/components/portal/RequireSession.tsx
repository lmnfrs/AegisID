import { Navigate, Outlet, useLocation, useParams } from 'react-router-dom';
import { Alert, Button } from '../ui';
import { useMe } from '../../hooks/useMe';
import { SessionMeContext } from '../../context/sessionMe';
import { tenantPathFor } from '../../lib/tenantPath';

// Layout route for /t/:slug. Renders its children only when the server confirms a session for this tenant.
export default function RequireSession() {
  const { slug } = useParams();
  const location = useLocation();
  const { status, me, refresh } = useMe(slug);

  if (status === 'anon') {
    return (
      <Navigate
        to={tenantPathFor(slug, '/login')}
        replace
        state={{ from: location.pathname }}
      />
    );
  }

  if (status === 'error') {
    return (
      <div className="stack" style={{ maxWidth: '520px', margin: 'var(--space-8) auto' }}>
        <Alert variant="error" title="Could not check your session">
          Your session could not be verified. Check your connection and try again.
        </Alert>
        <div>
          <Button type="button" onClick={refresh}>Retry</Button>
        </div>
      </div>
    );
  }

  if (status === 'authed' && me) {
    return (
      <SessionMeContext.Provider value={me}>
        <Outlet />
      </SessionMeContext.Provider>
    );
  }

  return (
    <div
      role="status"
      style={{ textAlign: 'center', padding: 'var(--space-8)', color: 'var(--fg-muted)', fontSize: '14px' }}
    >
      Checking your session...
    </div>
  );
}
