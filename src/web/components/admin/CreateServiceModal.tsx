import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { ICONS } from '../../lib/icons';

export const AVAILABLE_OIDC_SCOPES = ['openid', 'profile', 'email', 'offline_access'] as const;

interface CreateServiceModalProps {
  isOpen: boolean;
  tenantName: string;
  onClose: () => void;
  onCreate: (payload: {
    name: string;
    url: string;
    redirectUris: string[];
    scopes: string[];
  }) => void;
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
  isOpen,
  tenantName,
  onClose,
  onCreate,
}: CreateServiceModalProps) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [uriInput, setUriInput] = useState('');
  const [redirectUris, setRedirectUris] = useState<string[]>([]);
  const [scopes, setScopes] = useState<string[]>(['openid', 'profile', 'email']);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setUrl('');
      setUriInput('');
      setRedirectUris([]);
      setScopes(['openid', 'profile', 'email']);
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAddUri = () => {
    const clean = uriInput.trim();
    if (!clean) return;
    if (!isValidHttpUrl(clean)) {
      setError('Redirect URI must be a valid http:// or https:// URL.');
      return;
    }
    if (redirectUris.includes(clean)) {
      setError('This Redirect URI is already in the list.');
      return;
    }
    setRedirectUris((prev) => [...prev, clean]);
    setUriInput('');
    setError(null);
  };

  const handleRemoveUri = (uriToRemove: string) => {
    setRedirectUris((prev) => prev.filter((uri) => uri !== uriToRemove));
  };

  const toggleScope = (scope: string) => {
    if (scope === 'openid') return; 
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanUrl = url.trim();

    if (!cleanName) {
      setError('Please enter a service name.');
      return;
    }
    if (!isValidHttpUrl(cleanUrl)) {
      setError('Application URL must be a valid http:// or https:// URL.');
      return;
    }

    let finalUris = [...redirectUris];
    const pendingUri = uriInput.trim();
    if (pendingUri) {
      if (!isValidHttpUrl(pendingUri)) {
        setError('Redirect URI must be a valid http:// or https:// URL.');
        return;
      }
      if (!finalUris.includes(pendingUri)) {
        finalUris = [...finalUris, pendingUri];
      }
    }

    if (finalUris.length === 0) {
      setError('Please add at least one allowed Redirect URI.');
      return;
    }

    // TODO: Gọi API POST /t/:slug/api/admin/clients khi Backend sẵn sàng
    onCreate({
      name: cleanName,
      url: cleanUrl,
      redirectUris: finalUris,
      scopes,
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-service-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '540px', maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="modal__header">
          <h2 id="create-service-title" className="modal__title">
            Add OIDC Service to {tenantName}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" onClick={onClose}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack">
          <div className="field">
            <label htmlFor="service-name" className="field__label">
              Service Name
            </label>
            <input
              id="service-name"
              type="text"
              className="input"
              placeholder="e.g. LMS Portal, HR Workspace"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              required
              autoFocus
            />
          </div>

          <div className="field">
            <label htmlFor="service-url" className="field__label">
              Application Base URL
            </label>
            <input
              id="service-url"
              type="url"
              className="input"
              placeholder="https://lms.soict.edu.vn"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError(null);
              }}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="service-redirect-uri" className="field__label">
              Allowed Redirect URIs
            </label>
            <div className="row" style={{ gap: 'var(--space-2)' }}>
              <input
                id="service-redirect-uri"
                type="url"
                className="input"
                placeholder="https://lms.soict.edu.vn/auth/callback"
                value={uriInput}
                onChange={(e) => {
                  setUriInput(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddUri();
                  }
                }}
              />
              <button type="button" className="btn" onClick={handleAddUri}>
                <FontAwesomeIcon icon={ICONS.add} />
                <span>Add</span>
              </button>
            </div>
            <span className="field__hint">
              Exact callback URLs permitted for OAuth2 / OIDC authorization code flow.
            </span>

            {redirectUris.length > 0 && (
              <ul className="uri-list" style={{ marginTop: 'var(--space-2)' }}>
                {redirectUris.map((uri) => (
                  <li key={uri} className="uri-item">
                    <span>{uri}</span>
                    <button
                      type="button"
                      className="inline-icon-btn"
                      aria-label={`Remove ${uri}`}
                      onClick={() => handleRemoveUri(uri)}
                    >
                      <FontAwesomeIcon icon={ICONS.close} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="field">
            <span className="field__label">Allowed Scopes</span>
            <div className="scope-grid">
              {AVAILABLE_OIDC_SCOPES.map((scope) => {
                const isLocked = scope === 'openid';
                return (
                  <label
                    key={scope}
                    className={`scope-option ${isLocked ? 'scope-option--locked' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={scopes.includes(scope)}
                      disabled={isLocked}
                      onChange={() => toggleScope(scope)}
                    />
                    <code style={{ fontFamily: 'var(--mono)', fontSize: '13px' }}>{scope}</code>
                  </label>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="alert alert--error" style={{ fontSize: '13px' }}>
              {error}
            </div>
          )}

          <div className="modal__footer">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary">
              <FontAwesomeIcon icon={ICONS.add} />
              <span>Register Service</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}