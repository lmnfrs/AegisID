import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { OidcService } from '../../context/mock/AdminContext';
import { AVAILABLE_OIDC_SCOPES } from '../../lib/oidcScopes';
import { ICONS } from '../../lib/icons';

interface ClientConfigDrawerProps {
  service: (Omit<OidcService, 'status'> & { status?: OidcService['status'] }) | null;
  onClose: () => void;
  onSave?: (
    serviceId: string,
    patch: Partial<
      Pick<OidcService, 'name' | 'url' | 'status' | 'redirectUris' | 'postLogoutRedirectUris' | 'scopes'>
    >
  ) => void;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export default function ClientConfigDrawer({
  service,
  onClose,
  onSave,
}: ClientConfigDrawerProps) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<OidcService['status'] | undefined>(undefined);
  const [redirectUris, setRedirectUris] = useState<string[]>([]);
  const [uriInput, setUriInput] = useState('');
  const [postLogoutRedirectUris, setPostLogoutRedirectUris] = useState<string[]>([]);
  const [logoutUriInput, setLogoutUriInput] = useState('');
  const [scopes, setScopes] = useState<string[]>([]);
  const [copiedClientId, setCopiedClientId] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useResetOnChange([service], () => {
    if (service) {
      setName(service.name);
      setUrl(service.url);
      setStatus(service.status);
      setRedirectUris(service.redirectUris);
      setUriInput('');
      setPostLogoutRedirectUris(service.postLogoutRedirectUris);
      setLogoutUriInput('');
      setScopes(service.scopes);
      setCopiedClientId(false);
      setError(null);
    }
  });

  if (!service) return null;

  const handleCopyClientId = async () => {
    try {
      await navigator.clipboard.writeText(service.clientId);
      setCopiedClientId(true);
      window.setTimeout(() => setCopiedClientId(false), 2000);
    } catch {
      // Bỏ qua nếu trình duyệt chặn clipboard
    }
  };

  const handleAddRedirectUri = () => {
    const clean = uriInput.trim();
    if (!clean) return;
    if (!isValidHttpUrl(clean)) {
      setError('Redirect URI must be a valid http:// or https:// URL.');
      return;
    }
    if (redirectUris.includes(clean)) {
      setError('This Redirect URI already exists.');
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
      setError('This Post-Logout Redirect URI already exists.');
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
    if (!onSave) return;
    const cleanName = name.trim();
    const cleanUrl = url.trim();

    if (!cleanName) {
      setError('Service name cannot be empty.');
      return;
    }
    if (!isValidHttpUrl(cleanUrl)) {
      setError('Application URL must be a valid http:// or https:// URL.');
      return;
    }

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
      setError('At least one Redirect URI is required.');
      return;
    }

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

    // TODO: Gọi API PATCH /t/:slug/api/admin/clients/:id khi Backend sẵn sàng
    const patch: Partial<Pick<OidcService, 'name' | 'url' | 'status' | 'redirectUris' | 'postLogoutRedirectUris' | 'scopes'>> = {
      name: cleanName,
      url: cleanUrl,
      redirectUris: finalRedirectUris,
      postLogoutRedirectUris: finalLogoutUris,
      scopes,
    };
    if (status) patch.status = status;
    onSave(service.id, patch);
    onClose();
  };

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="service-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form onSubmit={handleSubmit} className="drawer">
        <div className="drawer__header">
          <div>
            <h2 id="service-drawer-title" style={{ fontSize: '18px', fontWeight: 700 }}>
              Configure {service.name}
            </h2>
            <div style={{ fontSize: '13px', color: 'var(--fg-muted)', marginTop: '2px' }}>
              Service ID: {service.id} &bull; Created {service.createdAt}
            </div>
          </div>
          <button type="button" className="inline-icon-btn" aria-label="Close drawer" onClick={onClose}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="drawer__section">
          <div className="portal-card__eyebrow" style={{ marginBottom: 'var(--space-2)' }}>
            OIDC Identity
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Client ID</span>
            <span className="row" style={{ gap: '6px' }}>
              <code className="drawer__kv-value" style={{ fontFamily: 'var(--mono)' }}>
                {service.clientId}
              </code>
              <button
                type="button"
                className="inline-icon-btn"
                aria-label="Copy Client ID"
                onClick={handleCopyClientId}
              >
                <FontAwesomeIcon icon={copiedClientId ? ICONS.check : ICONS.copy} />
              </button>
            </span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Client Type</span>
            <span className="drawer__kv-value">
              {service.clientType === 'PUBLIC' ? 'Public (PKCE S256)' : 'Confidential (Secret + PKCE)'}
            </span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Client Secret</span>
            <span className="drawer__kv-value" style={{ color: 'var(--fg-muted)', fontWeight: 500 }}>
              {service.clientType === 'PUBLIC'
                ? 'Not applicable (Public Client)'
                : 'Hashed (cannot be viewed again)'}
            </span>
          </div>
        </div>
        
        {!onSave && (
          <div className="field__hint" role="status" style={{ padding: '0 var(--space-4)' }}>
            Client configuration changes are managed directly in D1 for now.
          </div>
        )}
        <fieldset disabled={!onSave} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div className="field">
            <label htmlFor="edit-service-name" className="field__label">
              Service Name
            </label>
            <input
              id="edit-service-name"
              type="text"
              className="input"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="edit-service-url" className="field__label">
              Application URL
            </label>
            <input
              id="edit-service-url"
              type="url"
              className="input"
              value={url}
              placeholder={!url ? 'Unavailable' : undefined}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError(null);
              }}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="edit-service-status" className="field__label">
              Status
            </label>
            <select
              id="edit-service-status"
              className="input"
              value={status ?? ''}
              onChange={(e) => setStatus(e.target.value as OidcService['status'])}
            >
              {!status && <option value="">Unavailable</option>}
              <option value="ACTIVE">Active (Accepting OIDC requests)</option>
              <option value="INACTIVE">Inactive (Blocked from sign-in)</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="edit-redirect-uri" className="field__label">
              Redirect URIs ({redirectUris.length})
            </label>
            <div className="row" style={{ gap: 'var(--space-2)' }}>
              <input
                id="edit-redirect-uri"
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
            <label htmlFor="edit-logout-uri" className="field__label">
              Post-Logout Redirect URIs ({postLogoutRedirectUris.length})
            </label>
            <div className="row" style={{ gap: 'var(--space-2)' }}>
              <input
                id="edit-logout-uri"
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

        <div className="drawer__footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={!onSave}>
            <FontAwesomeIcon icon={ICONS.check} />
            <span>Save Changes</span>
          </button>
        </div>
      </form>
    </div>
  );
}
