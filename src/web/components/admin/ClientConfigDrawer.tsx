import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { updateService } from '../../lib/adminServices';
import type { OidcService, ServiceChanges, ServiceStatus } from '../../lib/adminServices';
import { AVAILABLE_OIDC_SCOPES } from '../../lib/oidcScopes';
import { ICONS } from '../../lib/icons';

interface ClientConfigDrawerProps {
  tenantSlug: string;
  service: OidcService | null;
  onClose: () => void;
  onSaved: (service: OidcService) => void;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// openid is always granted, so it is part of every scope set.
function scopeSet(list: readonly string[]): Set<string> {
  return new Set(['openid', ...list]);
}

function sameScopes(a: readonly string[], b: readonly string[]): boolean {
  const left = scopeSet(a);
  const right = scopeSet(b);
  return left.size === right.size && [...left].every((scope) => right.has(scope));
}

export default function ClientConfigDrawer({ tenantSlug, service, onClose, onSaved }: ClientConfigDrawerProps) {
  const { isBusy, needsConfirm, error, setError, submit, reset } = useStepUpSubmit(tenantSlug);
  const [name, setName] = useState('');
  const [redirectUri, setRedirectUri] = useState('');
  const [status, setStatus] = useState<ServiceStatus | ''>('');
  const [scopes, setScopes] = useState<string[]>([]);
  const [copiedClientId, setCopiedClientId] = useState(false);

  useResetOnChange([service], () => {
    setName(service?.name ?? '');
    setRedirectUri(service?.redirectUri ?? '');
    setStatus(service?.status ?? '');
    setScopes(service?.scopes ?? []);
    setCopiedClientId(false);
    reset();
  });

  if (!service) return null;

  const { clientUuid } = service;
  const cleanName = name.trim();
  const cleanRedirectUri = redirectUri.trim();
  const changes: ServiceChanges = {};
  if (cleanName !== service.name) changes.name = cleanName;
  if (cleanRedirectUri !== service.redirectUri) changes.redirectUri = cleanRedirectUri;
  if (!sameScopes(scopes, service.scopes)) changes.scopes = [...scopeSet(scopes)];
  if (status && status !== service.status) changes.status = status;
  const hasChanges = Object.keys(changes).length > 0;
  const redirectChanged = changes.redirectUri !== undefined;
  const disabling = service.status === 'active' && changes.status === 'disabled';
  const created = new Date(service.createdAt);
  const createdLabel = Number.isNaN(created.getTime()) ? 'Unavailable' : created.toISOString().slice(0, 10);

  const handleCopyClientId = async () => {
    try {
      await navigator.clipboard.writeText(service.clientId);
      setCopiedClientId(true);
      window.setTimeout(() => setCopiedClientId(false), 2000);
    } catch {
      // Bỏ qua nếu trình duyệt chặn clipboard
    }
  };

  const toggleScope = (scope: string) => {
    if (scope === 'openid') return;
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isBusy || !hasChanges) return;
    if (changes.name !== undefined && !cleanName) {
      setError('Service name cannot be empty.');
      return;
    }
    if (changes.redirectUri !== undefined && !isValidHttpUrl(cleanRedirectUri)) {
      setError('Redirect URI must be a valid http:// or https:// URL.');
      return;
    }
    const requested = changes;
    void submit(async () => {
      const updated = await updateService(tenantSlug, clientUuid, requested);
      onSaved(updated);
    });
  };

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="service-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
    >
      <form onSubmit={handleSubmit} className="drawer">
        <div className="drawer__header">
          <div>
            <h2 id="service-drawer-title" style={{ fontSize: '18px', fontWeight: 700 }}>
              Configure {service.name}
            </h2>
            <div style={{ fontSize: '13px', color: 'var(--fg-muted)', marginTop: '2px' }}>
              Service ID: {service.clientId} &bull; Created {createdLabel}
            </div>
          </div>
          <button type="button" className="inline-icon-btn" aria-label="Close drawer" disabled={isBusy} onClick={onClose}>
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
            <span className="drawer__kv-label">Client Secret</span>
            <span className="drawer__kv-value" style={{ color: 'var(--fg-muted)', fontWeight: 500 }}>
              Not applicable (Public Client)
            </span>
          </div>
        </div>

        <fieldset disabled={isBusy} onChange={() => setError(null)} className="stack" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div className="field">
            <label htmlFor="edit-service-name" className="field__label">
              Service Name
            </label>
            <input
              id="edit-service-name"
              type="text"
              className="input"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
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
              placeholder="Unavailable"
              disabled
            />
            <span className="field__hint">Application URL is unavailable.</span>
          </div>

          <div className="field">
            <label htmlFor="edit-service-client-type" className="field__label">
              Client Type
            </label>
            <select id="edit-service-client-type" className="input" value="public" disabled>
              <option value="public">Public Client (PKCE S256)</option>
            </select>
            <span className="field__hint">Changing the client type is unavailable.</span>
          </div>

          <div className="field">
            <label htmlFor="edit-redirect-uri" className="field__label">
              Redirect URI
            </label>
            <input
              id="edit-redirect-uri"
              type="url"
              className="input"
              value={redirectUri}
              maxLength={2048}
              onChange={(e) => setRedirectUri(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="edit-logout-uri" className="field__label">
              Post-Logout Redirect URIs
            </label>
            <div className="row" style={{ gap: 'var(--space-2)' }}>
              <input
                id="edit-logout-uri"
                type="url"
                className="input"
                placeholder="Unavailable"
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
            <label htmlFor="edit-service-status" className="field__label">
              Status
            </label>
            <select
              id="edit-service-status"
              className="input"
              value={status}
              onChange={(e) => setStatus(e.target.value as ServiceStatus)}
            >
              {!status && <option value="">Unavailable</option>}
              <option value="active">Active (Accepting OIDC requests)</option>
              <option value="disabled">Disabled (Blocked from sign-in)</option>
            </select>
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
                      checked={isLocked || scopes.includes(scope)}
                      disabled={isLocked}
                      onChange={() => toggleScope(scope)}
                    />
                    <code style={{ fontFamily: 'var(--mono)', fontSize: '13px' }}>{scope}</code>
                  </label>
                );
              })}
            </div>
          </div>
        </fieldset>

        {redirectChanged && (
          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            Sign-in to this app stops working until the app uses the new address.
          </div>
        )}
        {disabling && (
          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            Users can no longer sign in to this app. Apps may keep sessions they already have.
          </div>
        )}
        {error && (
          <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
            {error}
          </div>
        )}
        {needsConfirm && (
          <div className="alert alert--info" role="status" style={{ fontSize: '13px' }}>
            This change needs a recent passkey check. Confirm with your passkey to continue.
          </div>
        )}

        <div className="drawer__footer">
          <button type="button" className="btn" disabled={isBusy} onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn--primary"
            disabled={isBusy || !hasChanges}
            aria-busy={isBusy}
          >
            <FontAwesomeIcon icon={ICONS.check} />
            <span>{isBusy ? 'Saving...' : needsConfirm ? 'Confirm with Passkey' : 'Save Changes'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
