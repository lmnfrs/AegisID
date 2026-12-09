import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { OidcClientType } from '../../context/mock/AdminContext';
import { ICONS } from '../../lib/icons';

export const AVAILABLE_OIDC_SCOPES = ['openid', 'profile', 'email', 'offline_access'] as const;

interface CreateServiceModalProps {
  isOpen: boolean;
  tenantName: string;
  existingClientIds: string[];
  onClose: () => void;
  onCreate?: (payload: {
    name: string;
    clientId?: string;
    clientType: OidcClientType;
    url: string;
    redirectUris: string[];
    postLogoutRedirectUris: string[];
    scopes: string[];
  }) => void;
}

const CLIENT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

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
  existingClientIds,
  onClose,
  onCreate,
}: CreateServiceModalProps) {
  const [name, setName] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientType, setClientType] = useState<OidcClientType>('PUBLIC');
  const [url, setUrl] = useState('');
  const [uriInput, setUriInput] = useState('');
  const [redirectUris, setRedirectUris] = useState<string[]>([]);
  const [logoutUriInput, setLogoutUriInput] = useState('');
  const [postLogoutRedirectUris, setPostLogoutRedirectUris] = useState<string[]>([]);
  const [scopes, setScopes] = useState<string[]>(['openid', 'profile', 'email']);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setClientId('');
      setClientType('PUBLIC');
      setUrl('');
      setUriInput('');
      setRedirectUris([]);
      setLogoutUriInput('');
      setPostLogoutRedirectUris([]);
      setScopes(['openid', 'profile', 'email']);
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAddRedirectUri = () => {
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

  const handleAddLogoutUri = () => {
    const clean = logoutUriInput.trim();
    if (!clean) return;
    if (!isValidHttpUrl(clean)) {
      setError('Post-Logout Redirect URI must be a valid http:// or https:// URL.');
      return;
    }
    if (postLogoutRedirectUris.includes(clean)) {
      setError('This Post-Logout Redirect URI is already in the list.');
      return;
    }
    setPostLogoutRedirectUris((prev) => [...prev, clean]);
    setLogoutUriInput('');
    setError(null);
  };

  const toggleScope = (scope: string) => {
    if (scope === 'openid') return;
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!onCreate) return;
    const cleanName = name.trim();
    const cleanClientId = clientId.trim().toLowerCase();
    const cleanUrl = url.trim();

    if (!cleanName) {
      setError('Please enter a service name.');
      return;
    }

    if (cleanClientId) {
      if (!CLIENT_ID_PATTERN.test(cleanClientId)) {
        setError('Client ID must be 3-64 characters (lowercase letters, numbers, ".", "_", or "-").');
        return;
      }
      if (existingClientIds.some((existing) => existing.toLowerCase() === cleanClientId)) {
        setError(`Client ID "${cleanClientId}" already exists in this tenant.`);
        return;
      }
    }

    if (!isValidHttpUrl(cleanUrl)) {
      setError('Application URL must be a valid http:// or https:// URL.');
      return;
    }

    // Gộp Redirect URI đang nhập dở (giữ nguyên chuỗi gốc để đảm bảo exact match)
    let finalRedirectUris = [...redirectUris];
    const pendingRedirect = uriInput.trim();
    if (pendingRedirect) {
      if (!isValidHttpUrl(pendingRedirect)) {
        setError('Redirect URI must be a valid http:// or https:// URL.');
        return;
      }
      if (!finalRedirectUris.includes(pendingRedirect)) {
        finalRedirectUris = [...finalRedirectUris, pendingRedirect];
      }
    }

    if (finalRedirectUris.length === 0) {
      setError('Please add at least one allowed Redirect URI.');
      return;
    }

    // Gộp Post-Logout Redirect URI đang nhập dở nếu có
    let finalLogoutUris = [...postLogoutRedirectUris];
    const pendingLogout = logoutUriInput.trim();
    if (pendingLogout) {
      if (!isValidHttpUrl(pendingLogout)) {
        setError('Post-Logout Redirect URI must be a valid http:// or https:// URL.');
        return;
      }
      if (!finalLogoutUris.includes(pendingLogout)) {
        finalLogoutUris = [...finalLogoutUris, pendingLogout];
      }
    }

    // TODO: Gọi API POST /t/:slug/api/admin/clients khi Backend sẵn sàng
    onCreate({
      name: cleanName,
      clientId: cleanClientId || undefined,
      clientType,
      url: cleanUrl,
      redirectUris: finalRedirectUris,
      postLogoutRedirectUris: finalLogoutUris,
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
      <div className="modal" style={{ maxWidth: '560px', maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="modal__header">
          <h2 id="create-service-title" className="modal__title">
            Add OIDC Service to {tenantName}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" onClick={onClose}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack">
          {!onCreate && (
            <div className="field__hint" role="status">
              Service registrations are managed directly in D1 for now.
            </div>
          )}
          <fieldset disabled={!onCreate} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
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
                autoFocus
              />
            </div>

            <div className="field">
              <label htmlFor="service-client-id" className="field__label">
                Client ID (optional)
              </label>
              <input
                id="service-client-id"
                type="text"
                className="input"
                style={{ fontFamily: 'var(--mono)' }}
                placeholder="e.g. hust-sis-web (leave blank to auto-generate)"
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value);
                  if (error) setError(null);
                }}
              />
              <span className="field__hint">
                Matches the <code>aud</code> claim in ID Tokens and <code>VITE_CLIENT_ID</code> in the client app.
              </span>
            </div>

            <div className="field">
              <label htmlFor="service-client-type" className="field__label">
                Client Type
              </label>
              <select
                id="service-client-type"
                className="input"
                value={clientType}
                onChange={(e) => setClientType(e.target.value as OidcClientType)}
              >
                <option value="PUBLIC">Public Client (Browser SPA — PKCE S256 only, no secret)</option>
                <option value="CONFIDENTIAL">Confidential Client (Backend / BFF — Client Secret + PKCE S256)</option>
              </select>
              <span className="field__hint">
                {clientType === 'PUBLIC'
                  ? 'Recommended for pure frontend SPAs. No client_secret will be issued.'
                  : 'A one-time client_secret will be generated for server-side token exchange.'}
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
                Allowed Redirect URIs (Exact Match)
              </label>
              <div className="row" style={{ gap: 'var(--space-2)' }}>
                <input
                  id="service-redirect-uri"
                  type="url"
                  className="input"
                  placeholder="http://localhost:5174/callback"
                  value={uriInput}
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
                <button type="button" className="btn" onClick={handleAddRedirectUri}>
                  <FontAwesomeIcon icon={ICONS.add} />
                  <span>Add</span>
                </button>
              </div>
              <span className="field__hint">
                Matched character-for-character during <code>/authorize</code> (no wildcards).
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
                        onClick={() => setRedirectUris((prev) => prev.filter((item) => item !== uri))}
                      >
                        <FontAwesomeIcon icon={ICONS.close} />
                      </button>
                    </li>
                  ))}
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
                  value={logoutUriInput}
                  onChange={(e) => {
                    setLogoutUriInput(e.target.value);
                    if (error) setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddLogoutUri();
                    }
                  }}
                />
                <button type="button" className="btn" onClick={handleAddLogoutUri}>
                  <FontAwesomeIcon icon={ICONS.add} />
                  <span>Add</span>
                </button>
              </div>
              <span className="field__hint">
                Permitted return destinations after ending the central AegisID SSO session.
              </span>

              {postLogoutRedirectUris.length > 0 && (
                <ul className="uri-list" style={{ marginTop: 'var(--space-2)' }}>
                  {postLogoutRedirectUris.map((uri) => (
                    <li key={uri} className="uri-item">
                      <span>{uri}</span>
                      <button
                        type="button"
                        className="inline-icon-btn"
                        aria-label={`Remove ${uri}`}
                        onClick={() =>
                          setPostLogoutRedirectUris((prev) => prev.filter((item) => item !== uri))
                        }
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

          </fieldset>
          <div className="modal__footer">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={!onCreate}>
              <FontAwesomeIcon icon={ICONS.add} />
              <span>Register Service</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
