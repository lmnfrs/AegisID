import { useResetOnChange } from '../../hooks/useResetOnChange';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ManagedUser } from '../../lib/adminTypes';
import { setUserRole, setUsersStatus } from '../../lib/adminUsers';
import { ICONS } from '../../lib/icons';

export type AccountChange = 'reactivate' | 'make_admin' | 'remove_admin';

const CHANGE_COPY: Record<AccountChange, { title: string; body: string; info: string; button: string; icon: typeof ICONS.check }> = {
  reactivate: {
    title: 'Enable Account',
    body: 'Allow sign-in again for',
    info: 'They can sign in with their existing passkeys and authenticator app. Sessions and links that ended when the account was disabled stay ended.',
    button: 'Enable Account',
    icon: ICONS.check,
  },
  make_admin: {
    title: 'Make Administrator',
    body: 'Give administrator access to',
    info: 'They will be able to manage users, apps and recoveries in this tenant.',
    button: 'Make Administrator',
    icon: ICONS.adminShield,
  },
  remove_admin: {
    title: 'Remove Administrator Role',
    body: 'Remove administrator access from',
    info: 'They will become a standard user and lose access to the admin console. Their account and passkeys are not changed.',
    button: 'Remove Administrator Role',
    icon: ICONS.adminShield,
  },
};

interface AccountChangeDialogProps {
  tenantSlug: string;
  user: ManagedUser | null;
  change: AccountChange | null;
  onCancel: () => void;
  onChanged: (user: ManagedUser, change: AccountChange) => void;
}

export default function AccountChangeDialog({ tenantSlug, user, change, onCancel, onChanged }: AccountChangeDialogProps) {
  const { isBusy, needsConfirm, error, submit, reset } = useStepUpSubmit(tenantSlug);

  useResetOnChange([user, change], reset);

  if (!user || !change) return null;

  const copy = CHANGE_COPY[change];
  // A pending user has no passkey, and disabling removed their invitation.
  const info = change === 'reactivate' && user.status === 'PENDING_ENROLLMENT'
    ? 'They have not finished enrollment. Earlier invitation links stay ended, so issue a new enrollment link afterwards.'
    : copy.info;

  const handleConfirm = () =>
    void submit(async () => {
      if (change === 'reactivate') await setUsersStatus(tenantSlug, [user.id], 'active');
      else await setUserRole(tenantSlug, user.id, change === 'make_admin' ? 'admin' : 'user');
      onChanged(user, change);
    });

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-change-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onCancel();
      }}
    >
      <div className="modal" style={{ maxWidth: '460px' }}>
        <div className="modal__header">
          <h2 id="account-change-title" className="modal__title">
            {copy.title}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" disabled={isBusy} onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="stack">
          <p style={{ margin: 0, fontSize: '14px' }}>
            {copy.body} <b>{user.name}</b>
            {user.email && (
              <>
                {' '}
                (<code>{user.email}</code>)
              </>
            )}
            ?
          </p>

          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            {info}
          </div>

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
        </div>

        <div className="modal__footer">
          <button type="button" className="btn" disabled={isBusy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={change === 'remove_admin' ? 'btn btn--danger' : 'btn btn--primary'}
            disabled={isBusy}
            aria-busy={isBusy}
            onClick={handleConfirm}
          >
            <FontAwesomeIcon icon={copy.icon} />
            <span>{isBusy ? 'Saving...' : needsConfirm ? 'Confirm with Passkey' : copy.button}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
