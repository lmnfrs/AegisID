import { useResetOnChange } from '../../hooks/useResetOnChange';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { OidcService, ServiceStatus } from '../../lib/adminServices';
import { setServicesStatus } from '../../lib/adminServices';
import { ICONS } from '../../lib/icons';

// Matches the server limit for POST /services/status.
const MAX_BULK_SERVICES = 50;

interface BulkServiceStatusDialogProps {
  tenantSlug: string;
  services: OidcService[];
  status: ServiceStatus;
  onCancel: () => void;
  onDone: (changed: number) => void;
}

export default function BulkServiceStatusDialog({
  tenantSlug,
  services,
  status,
  onCancel,
  onDone,
}: BulkServiceStatusDialogProps) {
  const { isBusy, needsConfirm, error, submit, reset } = useStepUpSubmit(tenantSlug);

  useResetOnChange([services, status], reset);

  if (services.length === 0) return null;

  const count = services.length;
  const noun = count === 1 ? 'app' : 'apps';
  const isDisable = status === 'disabled';
  const verb = isDisable ? 'Disable' : 'Enable';
  const busyLabel = isDisable ? 'Disabling...' : 'Enabling...';
  const tooMany = count > MAX_BULK_SERVICES;

  const handleConfirm = () =>
    void submit(async () => {
      const changed = await setServicesStatus(tenantSlug, services.map((s) => s.clientUuid), status);
      onDone(changed);
    });

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-service-status-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onCancel();
      }}
    >
      <div className="modal" style={{ maxWidth: '520px' }}>
        <div className="modal__header">
          <h2 id="bulk-service-status-title" className="modal__title">
            {`${verb} ${count} ${noun}?`}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" disabled={isBusy} onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="stack">
          <p style={{ margin: 0, fontSize: '14px' }}>
            {isDisable ? 'Disable' : 'Enable'} <b>{count}</b> selected {noun}:
          </p>

          <ul className="bulk-recipient-list" aria-label={`Apps to be ${isDisable ? 'disabled' : 'enabled'}`}>
            {services.map((s) => (
              <li key={s.clientUuid} className="bulk-recipient-list__item">
                <span>
                  <b>{s.name}</b>
                </span>
                <code style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--fg-muted)' }}>
                  {s.clientId}
                </code>
              </li>
            ))}
          </ul>

          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            <FontAwesomeIcon icon={ICONS.lock} style={{ marginTop: '2px', flexShrink: 0 }} />
            <span>
              {isDisable
                ? 'Users can no longer sign in to these apps, and unused sign-in codes are deleted. Apps may keep sessions they already have.'
                : 'Users can sign in to these apps again.'}{' '}
              Apps already in that state are not changed. The change is recorded in the Tenant Audit Log.
            </span>
          </div>

          {tooMany && (
            <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
              You can change up to {MAX_BULK_SERVICES} apps at a time. Select fewer apps and try again.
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
        </div>

        <div className="modal__footer">
          <button type="button" className="btn" disabled={isBusy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={isDisable ? 'btn btn--danger' : 'btn btn--primary'}
            disabled={isBusy || tooMany}
            aria-busy={isBusy}
            onClick={handleConfirm}
          >
            <FontAwesomeIcon icon={isDisable ? ICONS.ban : ICONS.check} />
            <span>
              {isBusy
                ? busyLabel
                : needsConfirm
                  ? 'Confirm with Passkey'
                  : `${verb} (${count})`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
