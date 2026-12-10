import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { RecoveryRequestItem } from '../../context/mock/AdminContext';
import { ICONS } from '../../lib/icons';

interface RecoveryDecisionDialogProps {
  request: RecoveryRequestItem | null;
  decision: 'APPROVED' | 'REJECTED' | null;
  onCancel: () => void;
  onConfirm: (requestId: string, decision: 'APPROVED' | 'REJECTED', note?: string) => void;
}

export default function RecoveryDecisionDialog({
  request,
  decision,
  onCancel,
  onConfirm,
}: RecoveryDecisionDialogProps) {
  const [note, setNote] = useState('');
  const [confirmedReproofing, setConfirmedReproofing] = useState(false);

  useResetOnChange([request, decision], () => {
    setNote('');
    setConfirmedReproofing(false);
  });

  if (!request || !decision) return null;

  const isApprove = decision === 'APPROVED';
  // Approve chỉ cần tick xác nhận; Reject bắt buộc nhập lý do tối thiểu 5 ký tự để gửi email
  const canSubmit = isApprove ? confirmedReproofing : note.trim().length >= 5;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    // TODO: Gọi API POST /t/:slug/api/admin/recovery-requests/:id/(approve|reject) khi Backend sẵn sàng
    onConfirm(request.id, decision, isApprove ? undefined : note.trim());
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-decision-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="modal" style={{ maxWidth: '520px' }}>
        <div className="modal__header">
          <h2 id="recovery-decision-title" className="modal__title">
            {isApprove ? 'Approve Assisted Recovery' : 'Reject Recovery Request'}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack">
          {/* Thông tin yêu cầu */}
          <div className="drawer__section">
            <div className="drawer__kv">
              <span className="drawer__kv-label">Request No</span>
              <code className="drawer__kv-value" style={{ fontFamily: 'var(--mono)' }}>
                #{request.no}
              </code>
            </div>
            <div className="drawer__kv">
              <span className="drawer__kv-label">User</span>
              <span className="drawer__kv-value">
                {request.userName} (<code>{request.uid}</code>)
              </span>
            </div>
            <div className="drawer__kv">
              <span className="drawer__kv-label">Email</span>
              <code className="drawer__kv-value" style={{ fontFamily: 'var(--mono)' }}>
                {request.email}
              </code>
            </div>
            <div className="drawer__kv">
              <span className="drawer__kv-label">Submitted Reason</span>
              <span className="drawer__kv-value" style={{ fontWeight: 500 }}>
                {request.reason || 'Not provided'}
              </span>
            </div>
          </div>

          {isApprove ? (
            <>
              <div className="alert alert--info" style={{ fontSize: '13px' }}>
                <span>
                  Approving initiates a restricted, single-use <b>RECOVERY</b> session for this user to bind a new Passkey and re-enroll TOTP. It does <b>not</b> grant direct SSO access.
                </span>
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
                  checked={confirmedReproofing}
                  onChange={(e) => setConfirmedReproofing(e.target.checked)}
                  style={{ marginTop: '2px' }}
                />
                <span>
                  I confirm that I have independently re-proofed <b>{request.userName}</b>&apos;s identity out-of-band before approving recovery.
                </span>
              </label>
            </>
          ) : (
            <>
              <div className="alert alert--error" style={{ fontSize: '13px' }}>
                <p>Rejecting closes this request without issuing a recovery link. The reason you enter below will be sent to <b>{request.email}</b> so the user knows how to proceed.</p>
              </div>

              <div className="field">
                <label htmlFor="recovery-reject-reason" className="field__label">
                  Rejection Reason
                </label>
                <textarea
                  id="recovery-reject-reason"
                  className="input"
                  rows={3}
                  style={{ minHeight: '84px', paddingTop: '8px', paddingBottom: '8px', resize: 'vertical' }}
                  placeholder="e.g. Unable to verify your identity. Please bring your ID card to the IT desk to complete re-proofing."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  required
                  autoFocus
                />
                <span className="field__hint">
                  Minimum 5 characters. Included in the notification email to {request.email} and recorded in Audit Log.
                </span>
              </div>
            </>
          )}

          <div className="modal__footer">
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
            <button
              type="submit"
              className={isApprove ? 'btn btn--accept' : 'btn btn--danger'}
              style={isApprove ? { minHeight: '38px', padding: '0 16px', fontSize: '14px' } : undefined}
              disabled={!canSubmit}
            >
              <FontAwesomeIcon icon={isApprove ? ICONS.check : ICONS.close} />
              <span>{isApprove ? 'Approve & Issue Recovery' : 'Reject & Notify User'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}