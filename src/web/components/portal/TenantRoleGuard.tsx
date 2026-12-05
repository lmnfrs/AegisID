import { Link, Outlet, useParams } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { usePortal } from '../../context/mock/PortalContext';
import { useSessionMe } from '../../context/sessionMe';
import { ICONS } from '../../lib/icons';
import { tenantPathFor } from '../../lib/tenantPath';

export default function TenantRoleGuard() {
  const { currentTenant } = usePortal();
  const me = useSessionMe();
  const { slug } = useParams();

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
          You do not have <b>Tenant Admin</b> privileges in the organization <b>{currentTenant.name}</b> (<code>{currentTenant.slug}</code>). Please switch to an organization where you have admin rights or return to your user profile.
        </p>

        <Link to={tenantPathFor(slug, '/dash/profile')} className="btn btn--primary" style={{ textDecoration: 'none', marginTop: 'var(--space-2)' }}>
          <FontAwesomeIcon icon={ICONS.arrowLeft} />
          <span>Back to User Profile</span>
        </Link>
      </div>
    );
  }

  return <Outlet />;
}