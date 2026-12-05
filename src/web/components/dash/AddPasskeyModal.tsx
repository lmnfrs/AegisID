import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { usePasskeyAuth } from '../../hooks/usePasskeyAuth';
import { ICONS } from '../../lib/icons';
import { usePortal } from '../../context/mock/PortalContext';

interface AddPasskeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdded: (nickname: string, deviceInfo: string) => void;
}

function detectDeviceInfo(): { suggestedName: string; deviceInfo: string } {
  const ua = navigator.userAgent;
  const browser = ua.includes('Edg')
    ? 'Edge'
    : ua.includes('Chrome')
      ? 'Chrome'
      : ua.includes('Safari')
        ? 'Safari'
        : ua.includes('Firefox')
          ? 'Firefox'
          : 'Browser';

  if (ua.includes('iPhone')) return { suggestedName: 'My iPhone', deviceInfo: `iPhone (${browser})` };
  if (ua.includes('Android')) return { suggestedName: 'My Android Phone', deviceInfo: `Android (${browser})` };
  if (ua.includes('Mac OS')) return { suggestedName: 'MacBook', deviceInfo: `macOS (${browser})` };
  if (ua.includes('Windows')) return { suggestedName: 'Windows PC', deviceInfo: `Windows PC (${browser})` };
  return { suggestedName: 'My Device', deviceInfo: `Web Browser (${browser})` };
}

export default function AddPasskeyModal({ isOpen, onClose, onAdded }: AddPasskeyModalProps) {
  const { user, currentTenant } = usePortal();
  const { status, errorMessage, registerNewPasskey, resetStatus } = usePasskeyAuth(currentTenant.slug);
  const [nickname, setNickname] = useState('');
  const [deviceInfo, setDeviceInfo] = useState('');

  useEffect(() => {
    if (isOpen) {
      const detected = detectDeviceInfo();
      setNickname(detected.suggestedName);
      setDeviceInfo(detected.deviceInfo);
      resetStatus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isBusy = status === 'waiting' || status === 'verifying_server';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = nickname.trim() || 'Backup Passkey';
    const isSuccess = await registerNewPasskey(cleanName, {
      tenantSlug: currentTenant.slug,
      username: user.email,
      displayName: user.displayName,
    });
    if (isSuccess) {
      onAdded(cleanName, deviceInfo);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-passkey-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
    >
      <div className="modal">
        <div className="modal__header">
          <h2 id="add-passkey-title" className="modal__title">
            Add a new Passkey
          </h2>
          <button
            type="button"
            className="inline-icon-btn"
            aria-label="Close modal"
            disabled={isBusy}
            onClick={onClose}
          >
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        {status === 'success' ? (
          <div className="stack">
            <div className="alert alert--success" style={{ fontSize: '14px' }}>
              <FontAwesomeIcon icon={ICONS.check} style={{ marginTop: '3px' }} />
              <div>
                <div className="alert__title">Passkey added successfully</div>
                <div>
                  The device <b>{nickname.trim() || 'Backup Passkey'}</b> has been added to your account.
                </div>
              </div>
            </div>

            <div className="modal__footer">
              <button type="button" className="btn btn--primary" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="stack">
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
              Enter a memorable name for this device, then verify with Touch ID, Face ID, or Windows Hello (requires User Verification).
            </p>

            <div className="field">
              <label htmlFor="passkey-nickname" className="field__label">
                Device nickname
              </label>
              <input
                id="passkey-nickname"
                type="text"
                className="input"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="e.g. Work Laptop, Backup iPhone"
                disabled={isBusy}
                required
              />
              <span className="field__hint">Detected device: {deviceInfo}</span>
            </div>

            {isBusy && (
              <div className="alert alert--info" style={{ fontSize: '13px', alignItems: 'center' }}>
                <span className="spinner" />
                <span>
                  {status === 'waiting'
                    ? 'Waiting for fingerprint / face or PIN verification on your device...'
                    : 'Saving Passkey information to the system...'}
                </span>
              </div>
            )}

            {errorMessage && (
              <div className="alert alert--error" style={{ fontSize: '13px' }}>
                {errorMessage}
              </div>
            )}

            <div className="modal__footer">
              <button type="button" className="btn" disabled={isBusy} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn--primary" disabled={isBusy} aria-busy={isBusy}>
                {isBusy ? (
                  <>
                    <span className="spinner" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={ICONS.passkey} />
                    <span>Create Passkey</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}