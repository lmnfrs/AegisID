import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ManagedUser } from '../../context/mock/AdminContext';
import { ICONS } from '../../lib/icons';

interface ApproveEnrollmentDialogProps {
  users: ManagedUser[];
  skippedCount?: number;
  onCancel: () => void;
  onConfirm: (userIds: string[]) => void;
}

export default function ApproveEnrollmentDialog({
  users,
  skippedCount = 0,
  onCancel,
  onConfirm,
}: ApproveEnrollmentDialogProps) {
  const [confirmedProofing, setConfirmedProofing] = useState(false);

  useResetOnChange([users], () => {
    setConfirmedProofing(false);
  });

  if (users.length === 0) return null;

  const isBulk = users.length > 1;
  const firstUser = users[0];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="approve-enroll-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="modal" style={{ maxWidth: isBulk ? '520px' : '460px' }}>
        <div className="modal__header">
          <h2 id="approve-enroll-title" className="modal__title">
            {isBulk
              ? `Approve Enrollment for ${users.length} Users`
              : 'Approve First-Time Enrollment'}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="stack">
          {isBulk ? (
            <>
              <p style={{ margin: 0, fontSize: '14px' }}>
                Issue individual single-use Enrollment Magic Links (valid for 10 minutes) to the following{' '}
                <b>{users.length}</b> pending users:
              </p>

              <ul className="bulk-recipient-list" aria-label="Selected pending users">
                {users.map((u) => (
                  <li key={u.id} className="bulk-recipient-list__item">
                    <span style={{ fontWeight: 600 }}>{u.name}</span>
                    <code style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--fg-muted)' }}>
                      {u.email}
                    </code>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p style={{ margin: 0, fontSize: '14px' }}>
              Issue a single-use Enrollment Magic Link (valid for 10 minutes) for <b>{firstUser.name}</b> (
              <code>{firstUser.email}</code>)?
            </p>
          )}

          {skippedCount > 0 && (
            <div className="alert alert--info" style={{ fontSize: '13px' }}>
              <FontAwesomeIcon icon={ICONS.warning} style={{ marginTop: '2px', flexShrink: 0 }} />
              <span>
                <b>{skippedCount}</b> selected user(s) are already Active or Suspended and will be automatically skipped.
              </span>
            </div>
          )}

          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            Each issued enrollment link will be logged individually in the Tenant Audit Log under your Administrator account.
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
              checked={confirmedProofing}
              onChange={(e) => setConfirmedProofing(e.target.checked)}
              style={{ marginTop: '2px' }}
            />
            <span>
              {isBulk
                ? `I confirm that I have verified the real-world identity of all ${users.length} listed users according to organization proofing procedures.`
                : "I confirm that I have verified this user's real-world identity according to organization proofing procedures."}
            </span>
          </label>
        </div>

        <div className="modal__footer">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!confirmedProofing}
            onClick={() => onConfirm(users.map((u) => u.id))}
          >
            <FontAwesomeIcon icon={ICONS.contact} />
            <span>{isBulk ? `Approve & Send (${users.length})` : 'Approve & Send Link'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}