import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useSessionMe } from '../../context/sessionMe';
import { usePasskeys } from '../../hooks/usePasskeys';
import type { PasskeyItem } from '../../lib/passkeys';
import RevokeConfirmDialog from '../../components/dash/RevokeConfirmDialog';
import { ICONS } from '../../lib/icons';
import { tenantPathFor } from '../../lib/tenantPath';
import { stepUpPath } from '../../lib/stepup';

export default function DashPasskeys() {
  const me = useSessionMe();
  const navigate = useNavigate();
  const location = useLocation();
  const { items: passkeys, status, reload, rename, revoke } = usePasskeys(me.tenantSlug, me.tenantId, me.userId);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<PasskeyItem | null>(null);
  const [showGuide, setShowGuide] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNickname, setDraftNickname] = useState('');

  const isOnlyOnePasskey = passkeys.length <= 1;

  const handleStartRename = (item: PasskeyItem) => {
    setEditingId(item.id);
    setDraftNickname(item.nickname);
  };

  const handleSaveRename = async (e: FormEvent, passkeyId: string) => {
    e.preventDefault();
    if (!draftNickname.trim() || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      await rename(passkeyId, draftNickname.trim());
      setEditingId(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not rename the passkey.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevoke = async (passkeyId: string) => {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    try {
      await revoke(passkeyId);
    } catch (error) {
      if (error instanceof Error && 'status' in error && error.status === 403) {
        navigate(stepUpPath(me.tenantSlug, location.pathname));
        return;
      }
      setActionError(error instanceof Error ? error.message : 'Could not delete the passkey.');
    } finally {
      setBusy(false);
      setRevokeTarget(null);
    }
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Passkey Manager</h1>
        <p>Manage the devices you use to sign in without a password in {me.tenantName}.</p>
      </div>

      {actionError && (
        <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
          {actionError}
        </div>
      )}

      {status === 'loading' && (
        <div className="alert alert--info" role="status" style={{ fontSize: '13px', alignItems: 'center' }}>
          <span className="spinner" />
          <span>Loading your passkeys...</span>
        </div>
      )}

      {status === 'error' && (
        <div className="alert alert--error" role="alert" style={{ fontSize: '13px', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Could not load your passkeys.</span>
          <button type="button" className="btn" style={{ minHeight: '32px' }} onClick={() => void reload()}>
            Retry
          </button>
        </div>
      )}

      {status === 'ready' && passkeys.length === 1 && (
        <div className="passkey-banner" role="status">
          <FontAwesomeIcon icon={ICONS.warning} style={{ marginTop: '3px', flexShrink: 0 }} />
          <div>
            <div style={{ fontWeight: 700, fontSize: '14px' }}>Add another passkey</div>
            <div style={{ fontSize: '13px', marginTop: '2px' }}>
              Recommendation: You currently have one passkey. Add at least one backup device to avoid losing access.
            </div>
          </div>
        </div>
      )}

      {/* Passkey List */}
      <div className="stack" style={{ gap: 'var(--space-3)' }}>
        {passkeys.map((item) => {
          const isEditing = editingId === item.id;

          return (
            <div key={item.id} className="passkey-card">
              <div className="passkey-card__left">
                <div className="passkey-card__icon" aria-hidden="true">
                  <FontAwesomeIcon icon={ICONS.passkey} />
                </div>

                <div style={{ minWidth: 0, flex: 1 }}>
                  {isEditing ? (
                    <form
                      onSubmit={(e) => handleSaveRename(e, item.id)}
                      className="row"
                      style={{ gap: 'var(--space-2)' }}
                    >
                      <input
                        type="text"
                        className="input"
                        aria-label="Passkey nickname"
                        value={draftNickname}
                        onChange={(e) => setDraftNickname(e.target.value)}
                        style={{ minHeight: '34px', maxWidth: '220px', fontSize: '14px' }}
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="btn btn--primary"
                        aria-label="Save nickname"
                        style={{ minHeight: '34px', padding: '0 10px' }}
                      >
                        <FontAwesomeIcon icon={ICONS.check} />
                      </button>
                      <button
                        type="button"
                        className="btn"
                        aria-label="Cancel rename"
                        style={{ minHeight: '34px', padding: '0 10px' }}
                        onClick={() => setEditingId(null)}
                      >
                        <FontAwesomeIcon icon={ICONS.close} />
                      </button>
                    </form>
                  ) : (
                    <div className="row" style={{ gap: 'var(--space-2)' }}>
                      <span className="passkey-card__title">{item.nickname}</span>
                      <button
                        type="button"
                        className="inline-icon-btn"
                        aria-label={`Rename ${item.nickname}`}
                        title="Rename passkey"
                        onClick={() => handleStartRename(item)}
                      >
                        <FontAwesomeIcon icon={ICONS.edit} />
                      </button>
                    </div>
                  )}

                  <div className="passkey-card__meta">
                    {item.type !== 'unknown' && <>{item.type === 'platform' ? 'Platform' : 'Cross-platform'} &bull; </>}Added: {item.createdAt} &bull; Last used: {item.lastUsedAt}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="btn btn--danger"
                disabled={isOnlyOnePasskey || busy}
                title={
                  isOnlyOnePasskey
                    ? 'Cannot delete the only passkey. Add another device first.'
                    : `Delete ${item.nickname}`
                }
                onClick={() => setRevokeTarget(item)}
              >
                <span>Delete</span>
                <FontAwesomeIcon icon={ICONS.delete} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="passkey-footer-actions">
        <Link to={tenantPathFor(me.tenantSlug, '/dash/passkey/add')} className="link-btn">
          <FontAwesomeIcon icon={ICONS.add} />
          <span>Add a new Passkey</span>
        </Link>

        <button type="button" className="link-btn" onClick={() => setShowGuide((prev) => !prev)}>
          <FontAwesomeIcon icon={ICONS.help} />
          <span>How to create a passkey?</span>
        </button>
      </div>

      {showGuide && (
        <div className="alert alert--info" style={{ fontSize: '13px', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div className="alert__title">How to create a passkey</div>
            <ol style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
              <li>Press <b>+ Add a new Passkey</b> and confirm with a passkey you already have.</li>
              <li>Name the device, then confirm the biometric prompt (Touch ID, Face ID, Windows Hello or device PIN).</li>
              <li>It is recommended to register at least 2 different devices (e.g., phone and laptop) to avoid losing access.</li>
            </ol>
          </div>
          <button type="button" className="btn" style={{ minHeight: '32px' }} onClick={() => setShowGuide(false)}>
            Close
          </button>
        </div>
      )}

      <RevokeConfirmDialog
        passkey={revokeTarget}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={handleConfirmRevoke}
      />
    </div>
  );
}