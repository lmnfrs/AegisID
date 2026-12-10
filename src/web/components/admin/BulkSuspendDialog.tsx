import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ManagedUser } from '../../context/mock/AdminContext';
import { ICONS } from '../../lib/icons';

interface BulkSuspendDialogProps {
  users: ManagedUser[];
  protectedAdmins: ManagedUser[];
  skippedNonActiveCount: number;
  onCancel: () => void;
  onConfirm: (userIds: string[], reason: string) => void;
}

export default function BulkSuspendDialog({
  users,
  protectedAdmins,
  skippedNonActiveCount,
  onCancel,
  onConfirm,
}: BulkSuspendDialogProps) {
  const [reason, setReason] = useState('');
  const [confirmedImpact, setConfirmedImpact] = useState(false);

  useResetOnChange([users], () => {
    setReason('');
    setConfirmedImpact(false);
  });

  if (users.length === 0) return null;

  const isBulk = users.length > 1;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!confirmedImpact) return;
    onConfirm(
      users.map((u) => u.id),
      reason
    );
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-suspend-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="modal" style={{ maxWidth: '520px' }}>
        <div className="modal__header">
          <h2 id="bulk-suspend-title" className="modal__title">
            {isBulk ? `Suspend ${users.length} Users?` : `Suspend ${users[0].name}?`}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack">
          <p style={{ margin: 0, fontSize: '14px' }}>
            The following <b>{users.length}</b> active account(s) will be immediately disabled and blocked from signing in to this tenant:
          </p>

          <ul className="bulk-recipient-list" aria-label="Users to be suspended">
            {users.map((u) => (
              <li key={u.id} className="bulk-recipient-list__item">
                <span>
                  <b>{u.name}</b>{' '}
                  {u.role === 'ADMIN' && (
                    <span className="badge badge--danger" style={{ marginLeft: '4px' }}>
                      Admin
                    </span>
                  )}
                </span>
                <code style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--fg-muted)' }}>
                  {u.email}
                </code>
              </li>
            ))}
          </ul>

          {protectedAdmins.length > 0 && (
            <div className="alert alert--info" style={{ fontSize: '13px' }}>
              <FontAwesomeIcon icon={ICONS.adminShield} style={{ marginTop: '2px', flexShrink: 0 }} />
              <span>
                <b>Protected:</b> {protectedAdmins.map((a) => a.name).join(', ')} was automatically excluded to ensure this tenant keeps at least one active Administrator.
              </span>
            </div>
          )}

          {skippedNonActiveCount > 0 && (
            <div className="alert alert--info" style={{ fontSize: '13px' }}>
              <FontAwesomeIcon icon={ICONS.warning} style={{ marginTop: '2px', flexShrink: 0 }} />
              <span>
                <b>{skippedNonActiveCount}</b> selected user(s) are in Pending enrollment or already Disabled and will be skipped.
              </span>
            </div>
          )}

          <div className="field">
            <label htmlFor="bulk-suspend-reason" className="field__label">
              Reason for suspension (optional, recorded in Audit Log)
            </label>
            <input
              id="bulk-suspend-reason"
              type="text"
              className="input"
              placeholder="e.g. Offboarding batch, suspected compromised device"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 'var(--space-2)',
              fontSize: '13px',
              cursor: 'pointer',
              padding: 'var(--space-3)',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--border)',
              background: 'var(--bg)',
            }}
          >
            <input
              type="checkbox"
              checked={confirmedImpact}
              onChange={(e) => setConfirmedImpact(e.target.checked)}
              style={{ marginTop: '2px' }}
            />
            <span>
              I understand that active SSO sessions for {isBulk ? 'these accounts' : 'this account'} will be revoked immediately and logged in the Tenant Audit Log.
            </span>
          </label>

          <div className="modal__footer">
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn btn--danger" disabled={!confirmedImpact}>
              <FontAwesomeIcon icon={ICONS.ban} />
              <span>{isBulk ? `Disable (${users.length})` : 'Disable User'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}