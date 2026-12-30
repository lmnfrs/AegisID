import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ManagedUser } from '../../lib/adminTypes';
import { startAssistedRecovery } from '../../lib/adminUsers';
import { ICONS } from '../../lib/icons';

// The caller must keep `user` in state (a stable object). It resets the dialog whenever its identity changes.
interface AssistedRecoveryDialogProps<U extends Pick<ManagedUser, 'id' | 'name' | 'email'>> {
  tenantSlug: string;
  user: U | null;
  onCancel: () => void;
  onStarted: (user: U) => void;
}

export default function AssistedRecoveryDialog<U extends Pick<ManagedUser, 'id' | 'name' | 'email'>>({
  tenantSlug,
  user,
  onCancel,
  onStarted,
}: AssistedRecoveryDialogProps<U>) {
  const [confirmedIdentity, setConfirmedIdentity] = useState(false);
  const { isBusy, needsConfirm, error, submit, reset } = useStepUpSubmit(tenantSlug);

  useResetOnChange([user], () => {
    setConfirmedIdentity(false);
    reset();
  });

  if (!user) return null;

  const handleStart = () =>
    void submit(async () => {
      await startAssistedRecovery(tenantSlug, user.id);
      onStarted(user);
    });

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="assisted-recovery-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onCancel();
      }}
    >
      <div className="modal" style={{ maxWidth: '460px' }}>
        <div className="modal__header">
          <h2 id="assisted-recovery-title" className="modal__title">
            Start Assisted Recovery
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" disabled={isBusy} onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="stack">
          <p style={{ margin: 0, fontSize: '14px' }}>
            Email a single-use recovery link (valid for 15 minutes) to <b>{user.name}</b> (<code>{user.email}</code>)?
            Any recovery link sent earlier stops working.
          </p>

          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            When the user finishes recovery, all of their passkeys are replaced, they are signed out everywhere, and
            their authenticator app is removed. Each issued recovery link is recorded in the Tenant Audit Log under
            your Administrator account.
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
              checked={confirmedIdentity}
              onChange={(e) => setConfirmedIdentity(e.target.checked)}
              style={{ marginTop: '2px' }}
            />
            <span>
              I confirm that I have verified this user&apos;s real-world identity according to organization proofing
              procedures.
            </span>
          </label>

          {error && (
            <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
              {error}
            </div>
          )}

          {needsConfirm && (
            <div className="alert alert--info" role="status" style={{ fontSize: '13px' }}>
              Sending a recovery link needs a recent passkey check. Confirm with your passkey to continue.
            </div>
          )}
        </div>

        <div className="modal__footer">
          <button type="button" className="btn" disabled={isBusy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!confirmedIdentity || isBusy}
            aria-busy={isBusy}
            onClick={handleStart}
          >
            <FontAwesomeIcon icon={ICONS.contact} />
            <span>{isBusy ? 'Sending...' : needsConfirm ? 'Confirm with Passkey' : 'Send Recovery Link'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
