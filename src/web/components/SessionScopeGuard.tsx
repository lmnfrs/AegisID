import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { getSessionScope } from '../lib/sessionScope';

export default function SessionScopeGuard() {
  const location = useLocation();
  const scope = getSessionScope();

  if (scope === 'RECOVERY') {
    return (
      <Navigate
        to="/recover"
        replace
        state={{
          blockedFrom: location.pathname,
          reason: 'RECOVERY_SESSION_ISOLATED',
        }}
      />
    );
  }

  return <Outlet />;
}