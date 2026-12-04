import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ManagedUser } from '../../context/AdminContext';
import { ICONS } from '../../lib/icons';

interface UserActionDrawerProps {
  user: ManagedUser | null;
  isLastActiveAdmin: boolean;
  onClose: () => void;
  onRequestApproveEnrollment: (user: ManagedUser) => void;
  onToggleRole: (userId: string) => void;
  onToggleSuspend: (userId: string) => void;
}

export default function UserActionDrawer({
  user,
  isLastActiveAdmin,
  onClose,
  onRequestApproveEnrollment,
  onToggleRole,
  onToggleSuspend,
}: UserActionDrawerProps) {
  if (!user) return null;

  const isPending = user.status === 'PENDING_ENROLLMENT';
  const isSuspended = user.status === 'SUSPENDED';

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer">
        <div className="drawer__header">
          <div>
            <h2 id="user-drawer-title" style={{ fontSize: '18px', fontWeight: 700 }}>
              {user.name}
            </h2>
            <div style={{ fontSize: '13px', color: 'var(--fg-muted)', marginTop: '2px' }}>
              {user.email}
            </div>
          </div>
          <button type="button" className="inline-icon-btn" aria-label="Close drawer" onClick={onClose}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        {/* Thông tin cơ bản */}
        <div className="drawer__section">
          <div className="portal-card__eyebrow" style={{ marginBottom: 'var(--space-2)' }}>
            Account Overview
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">User ID</span>
            <code className="drawer__kv-value" style={{ fontFamily: 'var(--mono)' }}>
              {user.id}
            </code>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Role</span>
            <span className="drawer__kv-value">
              {user.role === 'ADMIN' ? 'Administrator' : 'User'}
            </span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Status</span>
            <span className="drawer__kv-value">
              {user.status === 'ACTIVE'
                ? 'Active'
                : user.status === 'PENDING_ENROLLMENT'
                  ? 'Pending enrollment'
                  : 'Suspended'}
            </span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Created Date</span>
            <span className="drawer__kv-value">{user.createdAt}</span>
          </div>
        </div>

        {/* Tóm tắt bảo mật (chỉ hiển thị thông tin tổng quát, tuyệt đối không lộ public key / TOTP secret) */}
        <div className="drawer__section">
          <div className="portal-card__eyebrow" style={{ marginBottom: 'var(--space-2)' }}>
            Authentication Summary
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Registered Passkeys</span>
            <span className="drawer__kv-value">{user.passkeyCount} device(s)</span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">TOTP Backup</span>
            <span className="drawer__kv-value">
              {user.totpEnabled ? 'Configured' : 'Not configured'}
            </span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Last Login</span>
            <span className="drawer__kv-value">{user.lastLogin}</span>
          </div>
          <p style={{ margin: '10px 0 0', fontSize: '12px', color: 'var(--fg-muted)' }}>
            For security compliance, raw WebAuthn public keys and TOTP secrets are never exposed in the Admin Console.
          </p>
        </div>

        {/* Các hành động quản trị */}
        <div className="stack" style={{ gap: 'var(--space-3)' }}>
          <div className="portal-card__eyebrow" style={{ marginBottom: 0 }}>
            Administrative Actions
          </div>

          {isPending && (
            <button
              type="button"
              className="btn btn--primary btn--block"
              onClick={() => onRequestApproveEnrollment(user)}
            >
              <FontAwesomeIcon icon={ICONS.contact} />
              <span>Approve &amp; Issue Enrollment Link</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn--block"
            disabled={isLastActiveAdmin && user.role === 'ADMIN'}
            title={
              isLastActiveAdmin && user.role === 'ADMIN'
                ? 'Cannot demote the last active Administrator in this tenant.'
                : undefined
            }
            onClick={() => onToggleRole(user.id)}
          >
            <FontAwesomeIcon icon={ICONS.adminShield} />
            <span>
              {user.role === 'ADMIN' ? 'Change Role to Standard User' : 'Promote to Tenant Administrator'}
            </span>
          </button>

          {!isPending && (
            <button
              type="button"
              className={isSuspended ? 'btn btn--primary btn--block' : 'btn btn--danger btn--block'}
              disabled={isLastActiveAdmin && !isSuspended}
              title={
                isLastActiveAdmin && !isSuspended
                  ? 'Cannot suspend the last active Administrator in this tenant.'
                  : undefined
              }
              onClick={() => onToggleSuspend(user.id)}
            >
              <FontAwesomeIcon icon={isSuspended ? ICONS.check : ICONS.ban} />
              <span>{isSuspended ? 'Reactivate Account' : 'Suspend Account'}</span>
            </button>
          )}

          {isLastActiveAdmin && (
            <div className="alert alert--info" style={{ fontSize: '12px' }}>
              Protected: This account is the last active Administrator in the tenant. Assign another Administrator before changing role or suspending.
            </div>
          )}
        </div>

        <div className="drawer__footer">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}