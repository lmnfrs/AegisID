import { useState } from 'react';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import { ICONS } from '../../lib/icons';
import { saveContact } from '../../lib/tenantContact';
import type { SaveContactResult, TenantContact } from '../../lib/tenantContact';

interface EditContactDialogProps {
  tenantSlug: string;
  contact: TenantContact;
  onClose: () => void;
  onSaved: (result: SaveContactResult) => void;
}

// Empty or whitespace-only values are saved as null.
function toNullable(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

// Mounted only while open, so its form state starts fresh each time the dialog opens.
export default function EditContactDialog({ tenantSlug, contact, onClose, onSaved }: EditContactDialogProps) {
  const [email, setEmail] = useState(contact.email ?? '');
  const [phone, setPhone] = useState(contact.phone ?? '');
  const [url, setUrl] = useState(contact.url ?? '');
  const [note, setNote] = useState(contact.note ?? '');
  const { isBusy, needsConfirm, error, setError, submit } = useStepUpSubmit(tenantSlug);

  const handleClose = () => {
    if (!isBusy) onClose();
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void submit(async () => {
      const result = await saveContact(tenantSlug, {
        email: toNullable(email),
        phone: toNullable(phone),
        url: toNullable(url),
        note: toNullable(note),
      });
      onSaved(result);
    });
  };

  // Editing a field clears the previous error so the user is not left looking at a stale message.
  const editField = (setter: (value: string) => void) => (value: string) => {
    setError(null);
    setter(value);
  };

  const setEmailValue = editField(setEmail);
  const setPhoneValue = editField(setPhone);
  const setUrlValue = editField(setUrl);
  const setNoteValue = editField(setNote);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-contact-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '520px', maxHeight: '90vh', overflowY: 'auto' }}>
        <form onSubmit={handleSubmit}>
          <div className="modal__header">
            <h2 id="edit-contact-title" className="modal__title">
              Edit Contact Details
            </h2>
            <button
              type="button"
              className="inline-icon-btn"
              aria-label="Close modal"
              disabled={isBusy}
              onClick={handleClose}
            >
              <FontAwesomeIcon icon={ICONS.close} />
            </button>
          </div>

          <div className="stack">
            <div className="alert alert--info" style={{ fontSize: '13px' }}>
              Every user in your organization can see these details.
            </div>

            <fieldset disabled={isBusy} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
              <div className="stack">
                <div className="field">
                  <label htmlFor="contact-email" className="field__label">
                    Support email
                  </label>
                  <input
                    id="contact-email"
                    className="input"
                    type="email"
                    autoFocus
                    value={email}
                    onChange={(e) => setEmailValue(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="contact-phone" className="field__label">
                    Phone number
                  </label>
                  <input
                    id="contact-phone"
                    className="input"
                    type="tel"
                    maxLength={32}
                    value={phone}
                    onChange={(e) => setPhoneValue(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="contact-url" className="field__label">
                    Web link
                  </label>
                  <input
                    id="contact-url"
                    className="input"
                    type="url"
                    maxLength={2048}
                    aria-describedby="contact-url-hint"
                    value={url}
                    onChange={(e) => setUrlValue(e.target.value)}
                  />
                  <span id="contact-url-hint" className="field__hint">
                    Must start with https://
                  </span>
                </div>

                <div className="field">
                  <label htmlFor="contact-note" className="field__label">
                    Note
                  </label>
                  <textarea
                    id="contact-note"
                    className="input"
                    style={{ paddingTop: 'var(--space-2)', paddingBottom: 'var(--space-2)', resize: 'vertical' }}
                    maxLength={500}
                    rows={4}
                    value={note}
                    onChange={(e) => setNoteValue(e.target.value)}
                  />
                </div>
              </div>
            </fieldset>

            {error && (
              <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
                {error}
              </div>
            )}

            {needsConfirm && (
              <div className="alert alert--info" role="status" style={{ fontSize: '13px' }}>
                Saving contact details needs a recent passkey check. Confirm with your passkey to continue.
              </div>
            )}
          </div>

          <div className="modal__footer">
            <button type="button" className="btn" disabled={isBusy} onClick={handleClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={isBusy} aria-busy={isBusy}>
              <FontAwesomeIcon icon={ICONS.edit} />
              <span>{isBusy ? 'Saving...' : needsConfirm ? 'Confirm with Passkey' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
