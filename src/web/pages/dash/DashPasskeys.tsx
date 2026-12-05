import { useState } from 'react';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { usePortal } from '../../context/mock/PortalContext';
import type { PasskeyItem } from '../../context/mock/PortalContext';
import AddPasskeyModal from '../../components/dash/AddPasskeyModal';
import RevokeConfirmDialog from '../../components/dash/RevokeConfirmDialog';
import { ICONS } from '../../lib/icons';

export default function DashPasskeys() {
  const { currentTenant, addPasskey, deletePasskey, renamePasskey } = usePortal();
  const { passkeys } = currentTenant;

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<PasskeyItem | null>(null);
  const [showGuide, setShowGuide] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNickname, setDraftNickname] = useState('');

  const isOnlyOnePasskey = passkeys.length <= 1;

  const handleStartRename = (item: PasskeyItem) => {
    setEditingId(item.id);
    setDraftNickname(item.nickname);
  };

  const handleSaveRename = (e: FormEvent, passkeyId: string) => {
    e.preventDefault();
    if (!draftNickname.trim()) return;
    // TODO: Call PATCH /t/:slug/api/v1/dash/passkeys/:id once the backend is ready
    renamePasskey(passkeyId, draftNickname);
    setEditingId(null);
  };

  const handleConfirmRevoke = (passkeyId: string) => {
    // TODO: Call DELETE /t/:slug/api/v1/dash/passkeys/:id once the backend is ready
    deletePasskey(passkeyId);
    setRevokeTarget(null);
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Passkey Manager</h1>
        <p>Manage the devices you use to sign in without a password in {currentTenant.name}.</p>
      </div>

      {passkeys.length === 1 && (
        <div className="passkey-banner" role="status">
          <FontAwesomeIcon icon={ICONS.warning} style={{ marginTop: '3px', flexShrink: 0 }} />
          <div>
            <div style={{ fontWeight: 700, fontSize: '14px' }}>Add more Passkey</div>
            <div style={{ fontSize: '13px', marginTop: '2px' }}>
              Recommendation: You currently have 01 Passkey. Add at least 01 backup device to avoid losing access.
            </div>
          </div>
        </div>
      )}

      {/* Passkey List */}
      <div className="stack" style={{ gap: 'var(--space-3)' }}>
        {passkeys.map((item) => {
          const isDesktop = /pc|laptop|windows|mac/i.test(item.deviceInfo);
          const isEditing = editingId === item.id;

          return (
            <div key={item.id} className="passkey-card">
              <div className="passkey-card__left">
                <div className="passkey-card__icon" aria-hidden="true">
                  <FontAwesomeIcon icon={isDesktop ? ICONS.laptop : ICONS.mobile} />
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
                    {item.deviceInfo} &bull; {item.type === 'platform' ? 'Platform' : 'Cross-platform'} &bull; Last used: {item.lastUsedAt}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="btn btn--danger"
                disabled={isOnlyOnePasskey}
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
        <button type="button" className="link-btn" onClick={() => setIsAddOpen(true)}>
          <FontAwesomeIcon icon={ICONS.add} />
          <span>Add a new Passkey</span>
        </button>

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
              <li>Press <b>+ Add a new Passkey</b> and give the device a memorable name.</li>
              <li>Confirm the biometric prompt (Touch ID, Face ID, Windows Hello or device PIN).</li>
              <li>It is recommended to register at least 2 different devices (e.g., phone and laptop) to avoid losing access.</li>
            </ol>
          </div>
          <button type="button" className="btn" style={{ minHeight: '32px' }} onClick={() => setShowGuide(false)}>
            Close
          </button>
        </div>
      )}

      <AddPasskeyModal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onAdded={(nickname, deviceInfo) => addPasskey(nickname, deviceInfo)}
      />

      <RevokeConfirmDialog
        passkey={revokeTarget}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={handleConfirmRevoke}
      />
    </div>
  );
}