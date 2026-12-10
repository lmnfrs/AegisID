import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { OidcService } from '../../context/mock/AdminContext';
import { ICONS } from '../../lib/icons';

interface SecretOneTimeModalProps {
  service: OidcService | null;
  oneTimeSecret: string | null;
  onClose: () => void;
}

export default function SecretOneTimeModal({
  service,
  oneTimeSecret,
  onClose,
}: SecretOneTimeModalProps) {
  const [copiedField, setCopiedField] = useState<'id' | 'secret' | null>(null);
  const [confirmedSaved, setConfirmedSaved] = useState(false);

  useResetOnChange([service, oneTimeSecret], () => {
    setCopiedField(null);
    setConfirmedSaved(false);
  });

  if (!service || !oneTimeSecret) return null;

  const handleCopy = async (value: string, field: 'id' | 'secret') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="one-time-secret-title"
    >
      <div className="modal" style={{ maxWidth: '520px' }}>
        <div className="modal__header">
          <h2 id="one-time-secret-title" className="modal__title">
            Service Credentials Created
          </h2>
        </div>

        <div className="stack">
          <div className="alert alert--error" style={{ fontSize: '13px' }}>
            <FontAwesomeIcon icon={ICONS.warning} style={{ marginTop: '2px', flexShrink: 0 }} />
            <div>
              <div className="alert__title">Save this Client Secret now — shown only once</div>
              <div>
                AegisID only stores a cryptographic hash of this secret. Once you close this dialog, it can <b>never</b> be viewed again.
              </div>
            </div>
          </div>

          <div className="field">
            <span className="field__label">Service</span>
            <div style={{ fontWeight: 600, fontSize: '14px' }}>
              {service.name} <span style={{ color: 'var(--fg-muted)', fontWeight: 400 }}>({service.id})</span>
            </div>
          </div>

          <div className="field">
            <span className="field__label">Client ID</span>
            <div className="secret-box">
              <code>{service.clientId}</code>
              <button
                type="button"
                className="btn"
                style={{ minHeight: '32px', padding: '0 10px', fontSize: '12px', flexShrink: 0 }}
                onClick={() => handleCopy(service.clientId, 'id')}
              >
                <FontAwesomeIcon icon={copiedField === 'id' ? ICONS.check : ICONS.copy} />
                <span>{copiedField === 'id' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="field">
            <span className="field__label">Client Secret (One-Time Display)</span>
            <div className="secret-box">
              <code>{oneTimeSecret}</code>
              <button
                type="button"
                className="btn btn--primary"
                style={{ minHeight: '32px', padding: '0 10px', fontSize: '12px', flexShrink: 0 }}
                onClick={() => handleCopy(oneTimeSecret, 'secret')}
              >
                <FontAwesomeIcon icon={copiedField === 'secret' ? ICONS.check : ICONS.copy} />
                <span>{copiedField === 'secret' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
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
              checked={confirmedSaved}
              onChange={(e) => setConfirmedSaved(e.target.checked)}
              style={{ marginTop: '2px' }}
            />
            <span>I have copied and stored this Client Secret in a secure vault.</span>
          </label>
        </div>

        <div className="modal__footer">
          <button
            type="button"
            className="btn btn--primary"
            disabled={!confirmedSaved}
            onClick={onClose}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}