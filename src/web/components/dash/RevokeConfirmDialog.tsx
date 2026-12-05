import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { PasskeyItem } from '../../context/mock/PortalContext';
import { ICONS } from '../../lib/icons';

interface RevokeConfirmDialogProps {
  passkey: PasskeyItem | null;
  onCancel: () => void;
  onConfirm: (passkeyId: string) => void;
}

export default function RevokeConfirmDialog({
  passkey,
  onCancel,
  onConfirm,
}: RevokeConfirmDialogProps) {
  if (!passkey) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="revoke-passkey-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="modal">
        <div className="modal__header">
          <h2 id="revoke-passkey-title" className="modal__title">
            Delete Passkey?
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="stack">
          <p style={{ margin: 0, fontSize: '14px' }}>
            Are you sure you want to revoke the passkey <b>{passkey.nickname}</b> ({passkey.deviceInfo})?
          </p>

          <div className="alert alert--error" style={{ fontSize: '13px' }}>
            After deletion, this device will no longer be able to log in to this organization. This action cannot be undone.
          </div>
        </div>

        <div className="modal__footer">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--danger"
            onClick={() => onConfirm(passkey.id)}
          >
            <FontAwesomeIcon icon={ICONS.delete} />
            <span>Delete Passkey</span>
          </button>
        </div>
      </div>
    </div>
  );
}