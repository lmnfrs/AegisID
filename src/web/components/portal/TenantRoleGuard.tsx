import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useMatch, useParams } from 'react-router-dom';
import type { ManagedUser } from '../../context/mock/AdminContext';
import type { Me } from '../../hooks/useMe';
import { loadAdminUsers } from '../../lib/adminUsers';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useSessionMe } from '../../context/sessionMe';
import { ICONS } from '../../lib/icons';
import { tenantPathFor } from '../../lib/tenantPath';

export default function TenantRoleGuard() {
  const me = useSessionMe();
  const { slug } = useParams();
  const usersRoute = useMatch('/t/:slug/admin/users');

  if (me.role !== 'admin') {
    return (
      <div className="card stack" style={{ maxWidth: '520px', margin: 'var(--space-8) auto', textAlign: 'center', alignItems: 'center' }}>
        <div
          style={{
            width: '52px',
            height: '52px',
            borderRadius: '50%',
            background: 'var(--danger-bg)',
            color: 'var(--danger)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '22px',
          }}
          aria-hidden="true"
        >
          <FontAwesomeIcon icon={ICONS.lock} />
        </div>

        <h2 style={{ fontSize: '20px', fontWeight: 700 }}>403 — Access Denied</h2>

        <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
          You do not have <b>Tenant Admin</b> privileges in the organization <b>{me.tenantName}</b> (<code>{me.tenantSlug}</code>). Please switch to an organization where you have admin rights or return to your user profile.
        </p>

        <Link to={tenantPathFor(slug, '/dash/profile')} className="btn btn--primary" style={{ textDecoration: 'none', marginTop: 'var(--space-2)' }}>
          <FontAwesomeIcon icon={ICONS.arrowLeft} />
          <span>Back to User Profile</span>
        </Link>
      </div>
    );
  }

  if (usersRoute && slug === me.tenantSlug) return <UsersOutlet me={me} />;
  return <Outlet />;
}
function UsersOutlet({ me }: { me: Me }) {
  const location = useLocation();
  const key = JSON.stringify([location.key, me.tenantId, me.userId, me.role]);
  const [result, setResult] = useState<{ key: string; users: ManagedUser[]; error: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    void loadAdminUsers(me.tenantSlug, me.tenantId, me.userId).then(
      (users) => { if (active) setResult({ key, users, error: false }); },
      () => { if (active) setResult({ key, users: [], error: true }); },
    );
    return () => { active = false; };
  }, [key, me.tenantId, me.tenantSlug, me.userId]);

  const value = result?.key === key ? result : null;
  return <Outlet context={{ users: value?.users ?? [], error: value?.error ?? false, loading: !value }} />;
}
