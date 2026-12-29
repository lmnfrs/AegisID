import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ManagedUser } from '../../lib/adminTypes';
import { setUsersStatus } from '../../lib/adminUsers';
import { ICONS } from '../../lib/icons';

// Matches the server limit for POST /users/status.
const MAX_BULK_USERS = 50;

interface BulkSuspendDialogProps {
  tenantSlug: string;
  users: ManagedUser[];
  self: ManagedUser | null;
  skippedNonActiveCount: number;
  onCancel: () => void;
  onSuspended: (users: ManagedUser[]) => void;
}

export default function BulkSuspendDialog({
  tenantSlug,
  users,
  self,
  skippedNonActiveCount,
  onCancel,
  onSuspended,
}: BulkSuspendDialogProps) {
  const [confirmedImpact, setConfirmedImpact] = useState(false);
  const { isBusy, needsConfirm, error, submit, reset } = useStepUpSubmit(tenantSlug);

  useResetOnChange([users], () => {
    setConfirmedImpact(false);
    reset();
  });

  if (users.length === 0) return null;

  const isBulk = users.length > 1;
  const tooMany = users.length > MAX_BULK_USERS;
  // Only the drawer can offer a pending user, one at a time. Bulk selection covers active users.
  const isPending = !isBulk && users[0].status === 'PENDING_ENROLLMENT';

  const handleSuspend = () =>
    void submit(async () => {
      await setUsersStatus(tenantSlug, users.map((u) => u.id), 'suspended');
      onSuspended(users);
    });

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-suspend-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onCancel();
      }}
    >
      <div className="modal" style={{ maxWidth: '520px' }}>
        <div className="modal__header">
          <h2 id="bulk-suspend-title" className="modal__title">
            {isBulk ? `Disable ${users.length} Users?` : `Disable ${users[0].name}?`}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" disabled={isBusy} onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="stack">
          <p style={{ margin: 0, fontSize: '14px' }}>
            {isPending ? (
              'This account has not finished enrollment. It will be disabled:'
            ) : (
              <>
                The following <b>{users.length}</b> active account(s) will be disabled and blocked from signing in to
                this tenant:
              </>
            )}
          </p>

          <ul className="bulk-recipient-list" aria-label="Users to be disabled">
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

          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            <FontAwesomeIcon icon={ICONS.lock} style={{ marginTop: '2px', flexShrink: 0 }} />
            <span>
              {isPending
                ? 'They have no sessions or passkeys yet. Any invitation link they have stops working.'
                : 'Sessions end immediately. Passkeys and authenticator app are kept. Apps the user is already signed in to may keep their own session.'}
            </span>
          </div>

          {self && (
            <div className="alert alert--info" style={{ fontSize: '13px' }}>
              <FontAwesomeIcon icon={ICONS.adminShield} style={{ marginTop: '2px', flexShrink: 0 }} />
              <span>
                <b>Your own account</b> was left out. An administrator cannot disable their own account.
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

          {tooMany && (
            <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
              You can disable up to {MAX_BULK_USERS} users at a time. Select fewer users and try again.
            </div>
          )}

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
              I understand that{' '}
              {isPending
                ? "this account's invitation link stops working"
                : `sessions for ${isBulk ? 'these accounts' : 'this account'} end immediately`}{' '}
              and the change is recorded in the Tenant Audit Log.
            </span>
          </label>

          {error && (
            <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
              {error}
            </div>
          )}

          {needsConfirm && (
            <div className="alert alert--info" role="status" style={{ fontSize: '13px' }}>
              Disabling an account needs a recent passkey check. Confirm with your passkey to continue.
            </div>
          )}
        </div>

        <div className="modal__footer">
          <button type="button" className="btn" disabled={isBusy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={!confirmedImpact || isBusy || tooMany}
            aria-busy={isBusy}
            onClick={handleSuspend}
          >
            <FontAwesomeIcon icon={ICONS.ban} />
            <span>
              {isBusy
                ? 'Disabling...'
                : needsConfirm
                  ? 'Confirm with Passkey'
                  : isBulk
                    ? `Disable (${users.length})`
                    : 'Disable User'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
