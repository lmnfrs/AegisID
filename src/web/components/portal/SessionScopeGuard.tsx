import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { getSessionScope } from '../../lib/sessionScope';
import { slugFromPathname, tenantPathFor } from '../../lib/tenantPath';

export default function SessionScopeGuard() {
  const location = useLocation();
  const scope = getSessionScope();

  if (scope === 'RECOVERY') {
    return (
      <Navigate
        to={tenantPathFor(slugFromPathname(location.pathname), '/recovery')}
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