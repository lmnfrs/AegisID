import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { ICONS } from '../../lib/icons';
import { registerPasskey } from '../../lib/passkeys';
import type { RegisterPhase, ServerPasskey } from '../../lib/passkeys';

interface AddPasskeyModalProps {
  isOpen: boolean;
  slug: string;
  onClose: () => void;
  onAdded: (passkey: ServerPasskey) => void;
}

function suggestName(): string {
  const ua = navigator.userAgent;
  if (ua.includes('iPhone')) return 'My iPhone';
  if (ua.includes('Android')) return 'My Android Phone';
  if (ua.includes('Mac OS')) return 'MacBook';
  if (ua.includes('Windows')) return 'Windows PC';
  return 'My Device';
}

const PHASE_TEXT: Record<RegisterPhase, string> = {
  reauth: 'Confirm it is you with one of your existing passkeys...',
  create: 'Waiting for fingerprint / face or PIN verification on this device...',
  saving: 'Saving passkey...',
};

export default function AddPasskeyModal({ isOpen, slug, onClose, onAdded }: AddPasskeyModalProps) {
  const [nickname, setNickname] = useState('');
  const [phase, setPhase] = useState<RegisterPhase | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setNickname(suggestName());
      setPhase(null);
      setDone(null);
      setErrorMessage(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isBusy = phase !== null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const cleanName = nickname.trim();
    if (!cleanName) return;
    setErrorMessage(null);
    try {
      const saved = await registerPasskey(slug, cleanName, setPhase);
      onAdded(saved);
      setDone(saved.nickname?.trim() || cleanName);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not add the passkey.');
    } finally {
      setPhase(null);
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

        {done !== null ? (
          <div className="stack">
            <div className="alert alert--success" style={{ fontSize: '14px' }}>
              <FontAwesomeIcon icon={ICONS.check} style={{ marginTop: '3px' }} />
              <div>
                <div className="alert__title">Passkey added successfully</div>
                <div>
                  The device <b>{done}</b> has been added to your account.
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
              <span className="field__hint">You will first confirm with an existing passkey, then create the new one.</span>
            </div>

            {isBusy && (
              <div className="alert alert--info" style={{ fontSize: '13px', alignItems: 'center' }}>
                <span className="spinner" />
                <span>
                  {phase ? PHASE_TEXT[phase] : ''}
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