import { useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useSessionMe } from '../../context/sessionMe';
import ChangeEmailDialog from '../../components/dash/ChangeEmailDialog';
import { ICONS } from '../../lib/icons';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getCountryName(country: string): string {
  try {
    if (typeof Intl.DisplayNames === 'function') {
      return new Intl.DisplayNames(undefined, { type: 'region' }).of(country) ?? country;
    }
  } catch {
    // Fall back to the server-provided country code.
  }
  return country;
}

function formatSessionTime(timestamp: number | undefined): string {
  if (timestamp === undefined) return 'Unavailable';
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString();
}

export default function DashProfile() {
  const me = useSessionMe();
  const [copiedId, setCopiedId] = useState(false);
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const displayName = me.fullName ?? me.username;
  const { lastSession } = me;
  const country = lastSession?.country ? getCountryName(lastSession.country) : null;

  const handleCopyUserId = async () => {
    try {
      await navigator.clipboard.writeText(me.userId);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      //
    }
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>User Profile</h1>
        <p>View your personal information and organization scope.</p>
      </div>

      {/* User Profile */}
      <section className="card" style={{ marginBottom: 0 }}>
        <div className="profile-hero">
          <div className="profile-hero__identity">
            <div className="profile-avatar" aria-hidden="true">
              {getInitials(displayName)}
            </div>

            <h2 style={{ fontSize: '18px', fontWeight: 700 }}>{displayName}</h2>
          </div>

          <div className="profile-hero__divider" aria-hidden="true" />

          <div className="profile-hero__meta">
            <div className="profile-meta-item">
              <span className="profile-meta-item__label">Full name:</span>
              <span className="profile-meta-item__value">{me.fullName ?? 'Not set'}</span>
            </div>

            <div className="profile-meta-item">
              <span className="profile-meta-item__label">Username:</span>
              <span className="profile-meta-item__value">{me.username}</span>
            </div>

            <div className="profile-meta-item">
              <span className="profile-meta-item__label">Role:</span>
              <span className={`badge ${me.role === 'admin' ? 'badge--danger' : 'badge--info'}`}>
                {me.role === 'admin' ? 'Admin' : 'User'}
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
              <button type="button" className="link-btn" onClick={() => setEmailDialogOpen(true)}>
                {me.email === null ? 'Set email' : me.emailVerified ? 'Change' : 'Verify'}
              </button>
            </div>

            <div className="profile-meta-item">
              <span className="profile-meta-item__label">User ID:</span>
              <code style={{ fontFamily: 'var(--mono)', fontSize: '13px', fontWeight: 600 }}>{me.userId}</code>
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

      {emailDialogOpen && (
        <ChangeEmailDialog
          tenantSlug={me.tenantSlug}
          currentEmail={me.email}
          verified={me.emailVerified}
          onClose={() => setEmailDialogOpen(false)}
        />
      )}

      <section className="card" style={{ marginBottom: 0 }}>
        <div className="portal-card__eyebrow">Account Status</div>
        {me.accountStatus ? (
          <span className={`badge ${me.accountStatus === 'active' ? 'badge--success' : 'badge--warning'}`}>
            {me.accountStatus === 'active' ? 'Active' : 'Pending Enrollment'}
          </span>
        ) : (
          <span className="profile-info-field__value">Unavailable</span>
        )}
      </section>

      <div className="profile-grid">
        <section className="card" style={{ marginBottom: 0 }}>
          <div className="portal-card__eyebrow">Tenant Information</div>

          <div className="stack">
            <div>
              <div className="profile-info-field__label">Description</div>
              <div className="profile-info-field__value" style={{ fontSize: '15px' }}>
                {me.tenantDescription ?? 'Not set'}
              </div>
            </div>

            <div>
              <div className="profile-info-field__label">Status</div>
              <div className="profile-info-field__value" style={{ fontSize: '15px' }}>
                {me.tenantStatus ? (me.tenantStatus === 'active' ? 'Active' : 'Inactive') : 'Unavailable'}
              </div>
            </div>

            <div>
              <div className="profile-info-field__label">Tenant name</div>
              <div className="profile-info-field__value" style={{ fontSize: '15px' }}>
                {me.tenantName}
              </div>
            </div>

            <div className="profile-info-grid">
              <div>
                <div className="profile-info-field__label">Tenant ID</div>
                <div className="profile-info-field__value" style={{ fontFamily: 'var(--mono)' }}>
                  {me.tenantId}
                </div>
              </div>

              <div>
                <div className="profile-info-field__label">Tenant Slug</div>
                <div className="profile-info-field__value" style={{ fontFamily: 'var(--mono)' }}>
                  {me.tenantSlug}
                </div>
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
                  <div className="session-box__title">{lastSession?.serviceName ?? 'Unavailable'}</div>
                  <div className="session-box__sub">
                    {country && <>{country} &bull; </>}
                    {formatSessionTime(lastSession?.createdAt)}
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
                  <FontAwesomeIcon icon={ICONS.passkey} />
                </div>
                <div>
                  <div className="session-box__title">{lastSession?.passkeyName ?? 'Unavailable'}</div>
                  <div className="session-box__sub">
                    {lastSession?.authenticatorAttachment === 'platform'
                      ? 'Platform'
                      : lastSession?.authenticatorAttachment === 'cross-platform'
                        ? 'Cross-platform'
                        : 'Unavailable'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
