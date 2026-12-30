import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ManagedUser } from '../../lib/adminTypes';
import { inviteAdminUsers } from '../../lib/adminUsers';
import type { BulkInviteResult } from '../../lib/adminUsers';
import { ICONS } from '../../lib/icons';

// Matches the server limit for POST /users/invitations.
const MAX_BULK_USERS = 50;

interface BulkInviteDialogProps {
  tenantSlug: string;
  users: ManagedUser[];
  excludedCount: number;
  onCancel: () => void;
  onSent: (users: ManagedUser[], result: BulkInviteResult) => void;
}

export default function BulkInviteDialog({
  tenantSlug,
  users,
  excludedCount,
  onCancel,
  onSent,
}: BulkInviteDialogProps) {
  const [confirmedProofing, setConfirmedProofing] = useState(false);
  const { isBusy, needsConfirm, error, submit, reset } = useStepUpSubmit(tenantSlug);

  useResetOnChange([users], () => {
    setConfirmedProofing(false);
    reset();
  });

  if (users.length === 0) return null;

  const tooMany = users.length > MAX_BULK_USERS;

  const handleSend = () =>
    void submit(async () => {
      const result = await inviteAdminUsers(tenantSlug, users.map((u) => u.id));
      onSent(users, result);
    });

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-invite-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onCancel();
      }}
    >
      <div className="modal" style={{ maxWidth: '520px' }}>
        <div className="modal__header">
          <h2 id="bulk-invite-title" className="modal__title">
            {`Approve Enrollment for ${users.length} Users`}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" disabled={isBusy} onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="stack">
          <p style={{ margin: 0, fontSize: '14px' }}>
            Each user listed below gets an email with their own single-use enrollment link, valid for 24 hours. Any link
            sent earlier stops working.
          </p>

          <ul className="bulk-recipient-list" aria-label="Users to be invited">
            {users.map((u) => (
              <li key={u.id} className="bulk-recipient-list__item">
                <span>
                  <b>{u.name}</b>
                </span>
                <code style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--fg-muted)' }}>
                  {u.email}
                </code>
              </li>
            ))}
          </ul>

          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            Each issued enrollment link is recorded in the Tenant Audit Log under your Administrator account.
          </div>

          {excludedCount > 0 && (
            <div className="alert alert--info" style={{ fontSize: '13px' }}>
              <FontAwesomeIcon icon={ICONS.warning} style={{ marginTop: '2px', flexShrink: 0 }} />
              <span>
                {excludedCount === 1
                  ? '1 selected user cannot be invited (active, disabled, or no email address) and will be left out.'
                  : `${excludedCount} selected users cannot be invited (active, disabled, or no email address) and will be left out.`}
              </span>
            </div>
          )}

          {tooMany && (
            <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
              You can invite up to {MAX_BULK_USERS} users at a time. Select fewer users and try again.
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
              checked={confirmedProofing}
              onChange={(e) => setConfirmedProofing(e.target.checked)}
              style={{ marginTop: '2px' }}
            />
            <span>
              I confirm that I have verified the real-world identity of all listed users according to organization
              proofing procedures.
            </span>
          </label>

          {error && (
            <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
              {error}
            </div>
          )}

          {needsConfirm && (
            <div className="alert alert--info" role="status" style={{ fontSize: '13px' }}>
              Sending links needs a recent passkey check. Confirm with your passkey to continue.
            </div>
          )}
        </div>

        <div className="modal__footer">
          <button type="button" className="btn" disabled={isBusy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!confirmedProofing || isBusy || tooMany}
            aria-busy={isBusy}
            onClick={handleSend}
          >
            <FontAwesomeIcon icon={ICONS.contact} />
            <span>
              {isBusy
                ? 'Sending...'
                : needsConfirm
                  ? 'Confirm with Passkey'
                  : `Approve & Send Links (${users.length})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
