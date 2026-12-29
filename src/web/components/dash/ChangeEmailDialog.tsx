import { useState } from 'react';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import { ICONS } from '../../lib/icons';
import { tenantPathFor } from '../../lib/tenantPath';

interface ChangeEmailDialogProps {
  tenantSlug: string;
  currentEmail: string | null;
  verified: boolean;
  onClose: () => void;
}

// Errors carry the server's message, except 500 (generic) and 429 without a message.
async function requestEmailChange(slug: string, email: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(tenantPathFor(slug, '/api/v1/dash/email'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
  } catch {
    throw new Error('Network error. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (res.ok && data?.ok === true) return;
  if (res.status === 429 && !data?.error) throw new Error('Too many attempts. Wait a minute and try again.');
  throw new Error(res.status !== 500 && data?.error ? data.error : 'Something went wrong. Please try again.');
}

export default function ChangeEmailDialog({ tenantSlug, currentEmail, verified, onClose }: ChangeEmailDialogProps) {
  const isUnverified = currentEmail !== null && !verified;
  const title = currentEmail === null ? 'Set recovery email' : isUnverified ? 'Verify your email' : 'Change recovery email';
  const [email, setEmail] = useState(isUnverified && currentEmail ? currentEmail : '');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { isBusy, needsConfirm, error, setError, submit } = useStepUpSubmit(tenantSlug);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBusy) return;
    const address = email.trim();
    void submit(async () => {
      await requestEmailChange(tenantSlug, address);
      setSentTo(address);
    });
  };

  const handleClose = () => {
    if (!isBusy) onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-email-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '460px' }}>
        <div className="modal__header">
          <h2 id="change-email-title" className="modal__title">
            {title}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" disabled={isBusy} onClick={handleClose}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        {sentTo !== null ? (
          <>
            <div className="stack">
              <div className="alert alert--success" role="status" style={{ fontSize: '13px' }}>
                A link was sent to <b>{sentTo}</b>. It is valid for 15 minutes. Your current email does not change
                until you open the link. After opening it, reload this page to see the update.
              </div>
            </div>
            <div className="modal__footer">
              <button type="button" className="btn btn--primary" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit}>
            <fieldset disabled={isBusy} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
              <div className="stack">
                <p style={{ margin: 0, fontSize: '14px' }}>
                  We will email a link to this address. Your current email does not change until you open the link.
                </p>

                <div className="field">
                  <label htmlFor="change-email-input" className="field__label">
                    Email address
                  </label>
                  <input
                    id="change-email-input"
                    type="email"
                    className="input"
                    required
                    maxLength={254}
                    autoFocus
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setError(null);
                    }}
                  />
                </div>

                {error && (
                  <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
                    {error}
                  </div>
                )}

                {needsConfirm && (
                  <div className="alert alert--info" role="status" style={{ fontSize: '13px' }}>
                    Changing your email needs a recent passkey check. Confirm with your passkey to continue.
                  </div>
                )}
              </div>
            </fieldset>

            <div className="modal__footer">
              <button type="button" className="btn" disabled={isBusy} onClick={handleClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn--primary" disabled={isBusy} aria-busy={isBusy}>
                <span>{isBusy ? 'Sending...' : needsConfirm ? 'Confirm with Passkey' : 'Send link'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
