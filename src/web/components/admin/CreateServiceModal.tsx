import { useState } from 'react';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import { ICONS } from '../../lib/icons';
import { AVAILABLE_OIDC_SCOPES } from '../../lib/oidcScopes';
import type { NewService } from '../../lib/adminServices';


export type CreateServiceInput = NewService;

interface CreateServiceModalProps {
  tenantSlug: string;
  tenantName: string;
  onClose: () => void;
  onCreate: (payload: CreateServiceInput) => Promise<void>;
}

const CLIENT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

function clientIdFromName(name: string): string {
  return name.normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .replace(/['’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, 64)
    .replace(/-$/, '');
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export default function CreateServiceModal({
  tenantSlug,
  tenantName,
  onClose,
  onCreate,
}: CreateServiceModalProps) {
  const { isBusy, needsConfirm, error, setError, submit } = useStepUpSubmit(tenantSlug);
  const [name, setName] = useState('');
  const [manualClientId, setManualClientId] = useState<string | null>(null);
  const [uriInput, setUriInput] = useState('');
  const [redirectUri, setRedirectUri] = useState('');
  const [scopes, setScopes] = useState<string[]>([...AVAILABLE_OIDC_SCOPES]);
  const clientId = manualClientId ?? clientIdFromName(name);

  const handleClose = () => {
    if (!isBusy) onClose();
  };

  const toggleScope = (scope: string) => {
    setScopes((current) => current.includes(scope)
      ? current.filter((item) => item !== scope)
      : [...current, scope]);
  };

  const handleAddRedirectUri = () => {
    const uri = uriInput.trim();
    if (!isValidHttpUrl(uri)) {
      setError('Enter a valid redirect URI.');
      return;
    }
    setRedirectUri(uri);
    setUriInput('');
    setError(null);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;

    const cleanName = name.trim();
    const cleanClientId = clientId.trim().toLowerCase();
    const uri = redirectUri || uriInput.trim();
    if (!cleanName) {
      setError('Please enter a service name.');
      return;
    }
    if (!cleanClientId) {
      setError('Please enter a client ID.');
      return;
    }
    if (!CLIENT_ID_PATTERN.test(cleanClientId)) {
      setError('Client ID must be 3–64 characters, start with a letter or number, and use only lowercase letters, numbers, periods, underscores, or hyphens.');
      return;
    }
    if (!isValidHttpUrl(uri)) {
      setError('Enter a valid redirect URI.');
      return;
    }

    // openid is always required, and the list keeps the order of AVAILABLE_OIDC_SCOPES.
    const selectedScopes = AVAILABLE_OIDC_SCOPES.filter((scope) => scope === 'openid' || scopes.includes(scope));

    void submit(() => onCreate({ name: cleanName, clientId: cleanClientId, redirectUri: uri, scopes: selectedScopes }));
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-service-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '560px', maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="modal__header">
          <h2 id="create-service-title" className="modal__title">
            Add OIDC Service to {tenantName}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" onClick={handleClose} disabled={isBusy}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack">
          <fieldset disabled={isBusy} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <div className="field">
              <label htmlFor="service-name" className="field__label">
                Service Name
              </label>
              <input
                id="service-name"
                type="text"
                className="input"
                placeholder="e.g. HUST SIS Portal, NovaCorp HR"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError(null);
                }}
                required
                maxLength={120}
                autoFocus
              />
            </div>

            <div className="field">
              <label htmlFor="service-client-id" className="field__label">
                Client ID
              </label>
              <input
                id="service-client-id"
                type="text"
                className="input"
                style={{ fontFamily: 'var(--mono)' }}
                placeholder="e.g. schools-math-app"
                value={clientId}
                required
                minLength={3}
                maxLength={64}
                onFocus={() => setManualClientId((current) => current ?? clientId)}
                onChange={(e) => {
                  setManualClientId(e.target.value);
                  if (error) setError(null);
                }}
              />
              <span className="field__hint">
                Fills from the service name until you focus this field. Use this ID in the client app's configuration.
              </span>
            </div>

            <div className="field">
              <label htmlFor="service-client-type" className="field__label">
                Client Type
              </label>
              <select
                id="service-client-type"
                className="input"
                value="PUBLIC"
                disabled
              >
                <option value="PUBLIC">Public Client (Browser SPA — PKCE S256 only, no secret)</option>
                <option value="CONFIDENTIAL">Confidential Client (Backend / BFF — Client Secret + PKCE S256)</option>
              </select>
              <span className="field__hint">
                Public clients use PKCE S256. Confidential clients are unavailable.
              </span>
            </div>

            <div className="field">
              <label htmlFor="service-url" className="field__label">
                Application Base URL
              </label>
              <input
                id="service-url"
                type="url"
                className="input"
                placeholder="http://localhost:5174"
                disabled
              />
              <span className="field__hint">Application base URLs are unavailable.</span>
            </div>

            <div className="field">
              <label htmlFor="service-redirect-uri" className="field__label">
                Redirect URI (Exact Match)
              </label>
              <div className="row" style={{ gap: 'var(--space-2)' }}>
                <input
                  id="service-redirect-uri"
                  type="url"
                  className="input"
                  placeholder="http://localhost:5174/callback"
                  value={uriInput}
                  maxLength={2048}
                  disabled={Boolean(redirectUri)}
                  onChange={(e) => {
                    setUriInput(e.target.value);
                    if (error) setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddRedirectUri();
                    }
                  }}
                />
                <button type="button" className="btn" onClick={handleAddRedirectUri} disabled={Boolean(redirectUri) || !uriInput.trim()}>
                  <FontAwesomeIcon icon={ICONS.add} />
                  <span>Add</span>
                </button>
              </div>
              <span className="field__hint">
                Enter one HTTPS URI. HTTP is allowed for loopback development. The URI is matched character-for-character.
              </span>

              {redirectUri && (
                <ul className="uri-list" style={{ marginTop: 'var(--space-2)' }}>
                  <li className="uri-item">
                    <span>{redirectUri}</span>
                    <button
                      type="button"
                      className="inline-icon-btn"
                      aria-label={`Remove ${redirectUri}`}
                      onClick={() => {
                        setUriInput(redirectUri);
                        setRedirectUri('');
                        setError(null);
                      }}
                    >
                      <FontAwesomeIcon icon={ICONS.close} />
                    </button>
                  </li>
                </ul>
              )}
            </div>

            <div className="field">
              <label htmlFor="service-logout-uri" className="field__label">
                Post-Logout Redirect URIs (for Global SSO Logout)
              </label>
              <div className="row" style={{ gap: 'var(--space-2)' }}>
                <input
                  id="service-logout-uri"
                  type="url"
                  className="input"
                  placeholder="http://localhost:5174/"
                  disabled
                />
                <button type="button" className="btn" disabled>
                  <FontAwesomeIcon icon={ICONS.add} />
                  <span>Add</span>
                </button>
              </div>
              <span className="field__hint">Post-logout redirect URIs are unavailable.</span>
            </div>

            <div className="field">
              <span className="field__label">Allowed Scopes</span>
              <div className="scope-grid">
                {AVAILABLE_OIDC_SCOPES.map((scope) => {
                  const isLocked = scope === 'openid';
                  return (
                    <label key={scope} className={`scope-option ${isLocked ? 'scope-option--locked' : ''}`}>
                      <input
                        type="checkbox"
                        checked={isLocked || scopes.includes(scope)}
                        disabled={isLocked}
                        onChange={() => toggleScope(scope)}
                      />
                      <code style={{ fontFamily: 'var(--mono)', fontSize: '13px' }}>{scope}</code>
                    </label>
                  );
                })}
              </div>
              <span className="field__hint">openid is always required.</span>
            </div>

            {error && (
              <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
                {error}
              </div>
            )}
            {needsConfirm && (
              <div className="alert alert--info" role="status" style={{ fontSize: '13px' }}>
                Registering an app needs a recent passkey check. Confirm with your passkey to continue.
              </div>
            )}

          </fieldset>
          <div className="modal__footer">
            <button type="button" className="btn" onClick={handleClose} disabled={isBusy}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={isBusy} aria-busy={isBusy}>
              <FontAwesomeIcon icon={ICONS.add} />
              <span>{isBusy ? 'Registering…' : needsConfirm ? 'Confirm with Passkey' : 'Register Service'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
