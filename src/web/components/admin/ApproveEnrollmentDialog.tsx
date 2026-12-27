import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ManagedUser } from '../../context/mock/AdminContext';
import { inviteAdminUser } from '../../lib/adminUsers';
import { ICONS } from '../../lib/icons';

interface ApproveEnrollmentDialogProps {
  tenantSlug: string;
  user: ManagedUser | null;
  onCancel: () => void;
  onSent: (user: ManagedUser) => void;
}

export default function ApproveEnrollmentDialog({ tenantSlug, user, onCancel, onSent }: ApproveEnrollmentDialogProps) {
  const [confirmedProofing, setConfirmedProofing] = useState(false);
  const { isBusy, needsConfirm, error, submit, reset } = useStepUpSubmit(tenantSlug);

  useResetOnChange([user], () => {
    setConfirmedProofing(false);
    reset();
  });

  if (!user) return null;

  const handleSend = () =>
    void submit(async () => {
      await inviteAdminUser(tenantSlug, user.id);
      onSent(user);
    });

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="approve-enroll-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onCancel();
      }}
    >
      <div className="modal" style={{ maxWidth: '460px' }}>
        <div className="modal__header">
          <h2 id="approve-enroll-title" className="modal__title">
            Approve First-Time Enrollment
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" disabled={isBusy} onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="stack">
          <p style={{ margin: 0, fontSize: '14px' }}>
            Email a single-use enrollment link (valid for 24 hours) to <b>{user.name}</b> (<code>{user.email}</code>)?
            Any link sent earlier stops working.
          </p>

          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            Each issued enrollment link is recorded in the Tenant Audit Log under your Administrator account.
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
              I confirm that I have verified this user&apos;s real-world identity according to organization proofing
              procedures.
            </span>
          </label>

          {error && (
            <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
              {error}
            </div>
          )}

          {needsConfirm && (
            <div className="alert alert--info" role="status" style={{ fontSize: '13px' }}>
              Sending a link needs a recent passkey check. Confirm with your passkey to continue.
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
            disabled={!confirmedProofing || isBusy}
            aria-busy={isBusy}
            onClick={handleSend}
          >
            <FontAwesomeIcon icon={ICONS.contact} />
            <span>{isBusy ? 'Sending...' : needsConfirm ? 'Confirm with Passkey' : 'Approve & Send Link'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
