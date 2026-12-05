import { useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { usePortal } from '../../context/mock/PortalContext';
import { useSessionMe } from '../../context/sessionMe';
import { ICONS } from '../../lib/icons';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function DashProfile() {
  const { user, currentTenant } = usePortal();
  const me = useSessionMe();
  const [copiedId, setCopiedId] = useState(false);

  const handleCopyUserId = async () => {
    try {
      await navigator.clipboard.writeText(user.id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      //
    }
  };

  const isDesktopPasskey = /pc|laptop|windows|mac/i.test(currentTenant.lastSession.passkeyDevice);

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>User Profile</h1>
        <p>View your personal information, organization scope, and recent authentication session.</p>
      </div>

      {/* User Profile */}
      <section className="card" style={{ marginBottom: 0 }}>
        <div className="profile-hero">
          <div className="profile-hero__identity">
            <div className="profile-avatar" aria-hidden="true">
              {getInitials(user.displayName)}
            </div>

            <div className="stack" style={{ gap: 'var(--space-2)' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700 }}>{user.displayName}</h2>

              <div>
                {user.status === 'ACTIVE' ? (
                  <span className="badge badge--success">Active</span>
                ) : (
                  <span className="badge badge--warning">Pending Enrollment</span>
                )}
              </div>
            </div>
          </div>

          <div className="profile-hero__divider" aria-hidden="true" />

          <div className="profile-hero__meta">
            <div className="profile-meta-item">
              <span className="profile-meta-item__label">Username:</span>
              <span className="profile-meta-item__value">{me.username}</span>
            </div>

            <div className="profile-meta-item">
              <span className="profile-meta-item__label">Role:</span>
              <span className={`badge ${currentTenant.role === 'ADMIN' ? 'badge--danger' : 'badge--info'}`}>
                {currentTenant.role === 'ADMIN' ? 'Admin' : 'User'}
              </span>
            </div>

            <div className="profile-meta-item">
              <span className="profile-meta-item__label">Email:</span>
              <span className="profile-meta-item__value">{me.email ?? 'No email on file'}</span>
              {me.email && (
                me.emailVerified ? (
                  <span className="badge badge--success">Verified</span>
                ) : (
                  <span className="badge badge--warning">Not verified</span>
                )
              )}
            </div>

            <div className="profile-meta-item">
              <span className="profile-meta-item__label">User ID:</span>
              <code style={{ fontFamily: 'var(--mono)', fontSize: '13px', fontWeight: 600 }}>{user.id}</code>
              <button
                type="button"
                className="inline-icon-btn"
                onClick={handleCopyUserId}
                aria-label="Copy User ID"
              >
                <FontAwesomeIcon icon={copiedId ? ICONS.check : ICONS.copy} />                
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Tenant Information & Last Session */}
      <div className="profile-grid">
        <section className="card" style={{ marginBottom: 0 }}>
          <div className="portal-card__eyebrow">Tenant Information</div>

          <div className="stack">
            <div>
              <div className="profile-info-field__label">Tenant name</div>
              <div className="profile-info-field__value" style={{ fontSize: '15px' }}>
                {currentTenant.name}
              </div>
              <div style={{ fontSize: '13px', color: 'var(--fg-muted)', marginTop: '2px' }}>
                {currentTenant.description}
              </div>
            </div>

            <div className="profile-info-grid">
              <div>
                <div className="profile-info-field__label">Tenant ID</div>
                <div className="profile-info-field__value" style={{ fontFamily: 'var(--mono)' }}>
                  {currentTenant.id}
                </div>
              </div>

              <div>
                <div className="profile-info-field__label">Status</div>
                <div className="profile-info-field__value">
                  <span className="badge badge--success">{currentTenant.status}</span>
                </div>
              </div>

              <div>
                <div className="profile-info-field__label">Tenant Slug</div>
                <div className="profile-info-field__value" style={{ fontFamily: 'var(--mono)' }}>
                  {currentTenant.slug}
                </div>
              </div>

              <div>
                <div className="profile-info-field__label">Your Role</div>
                <div className="profile-info-field__value">{currentTenant.role}</div>
              </div>
            </div>
          </div>
        </section>

        <section className="card" style={{ marginBottom: 0 }}>
          <div className="portal-card__eyebrow">Last Session</div>

          <div className="stack">
            <div>
              <div className="profile-info-field__label" style={{ marginBottom: 'var(--space-2)' }}>
                Service Used
              </div>
              <div className="session-box">
                <div className="session-box__icon" aria-hidden="true">
                  <FontAwesomeIcon icon={ICONS.globe} />
                </div>
                <div>
                  <div className="session-box__title">
                    {currentTenant.lastSession.serviceDomain} &bull; {currentTenant.lastSession.serviceName}
                  </div>
                  <div className="session-box__sub">
                    {currentTenant.lastSession.location} &bull; {currentTenant.lastSession.time}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="profile-info-field__label" style={{ marginBottom: 'var(--space-2)' }}>
                Passkey Used
              </div>
              <div className="session-box">
                <div className="session-box__icon" aria-hidden="true">
                  <FontAwesomeIcon icon={isDesktopPasskey ? ICONS.laptop : ICONS.mobile} />
                </div>
                <div>
                  <div className="session-box__title">{currentTenant.lastSession.passkeyName}</div>
                  <div className="session-box__sub">{currentTenant.lastSession.passkeyDevice}</div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}