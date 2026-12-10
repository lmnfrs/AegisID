import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { OidcService } from '../../context/mock/AdminContext';
import { ICONS } from '../../lib/icons';

interface BulkServiceStatusDialogProps {
  services: OidcService[];
  targetStatus: OidcService['status'];
  skippedCount?: number;
  onCancel: () => void;
  onConfirm: (serviceIds: string[], nextStatus: OidcService['status'], reason: string) => void;
}

export default function BulkServiceStatusDialog({
  services,
  targetStatus,
  skippedCount = 0,
  onCancel,
  onConfirm,
}: BulkServiceStatusDialogProps) {
  const [reason, setReason] = useState('');
  const [confirmedImpact, setConfirmedImpact] = useState(false);

  useResetOnChange([services, targetStatus], () => {
    setReason('');
    setConfirmedImpact(false);
  });

  if (services.length === 0) return null;

  const isDeactivate = targetStatus === 'INACTIVE';
  const isBulk = services.length > 1;
  const canSubmit = !isDeactivate || confirmedImpact;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onConfirm(
      services.map((s) => s.id),
      targetStatus,
      reason
    );
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-service-status-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="modal" style={{ maxWidth: '520px' }}>
        <div className="modal__header">
          <h2 id="bulk-service-status-title" className="modal__title">
            {isDeactivate
              ? isBulk
                ? `Deactivate ${services.length} Services?`
                : `Deactivate ${services[0].name}?`
              : isBulk
                ? `Activate ${services.length} Services?`
                : `Activate ${services[0].name}?`}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" onClick={onCancel}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack">
          <p style={{ margin: 0, fontSize: '14px' }}>
            {isDeactivate ? (
              <>
                The following <b>{services.length}</b> OIDC service(s) will be set to <b>Inactive</b> and blocked from initiating new sign-ins:
              </>
            ) : (
              <>
                The following <b>{services.length}</b> OIDC service(s) will be set to <b>Active</b> and allowed to accept OIDC authentication requests:
              </>
            )}
          </p>

          <ul className="bulk-recipient-list" aria-label="Target services">
            {services.map((s) => (
              <li key={s.id} className="bulk-recipient-list__item">
                <span>
                  <b>{s.name}</b>{' '}
                  <span style={{ color: 'var(--fg-muted)', fontSize: '12px' }}>({s.id})</span>
                </span>
                <code style={{ fontFamily: 'var(--mono)', fontSize: '12px', color: 'var(--fg-muted)' }}>
                  {s.clientId}
                </code>
              </li>
            ))}
          </ul>

          {skippedCount > 0 && (
            <div className="alert alert--info" style={{ fontSize: '13px' }}>
              <FontAwesomeIcon icon={ICONS.warning} style={{ marginTop: '2px', flexShrink: 0 }} />
              <span>
                <b>{skippedCount}</b> selected service(s) are already{' '}
                {isDeactivate ? 'Inactive' : 'Active'} and will be skipped.
              </span>
            </div>
          )}

          <div className="field">
            <label htmlFor="bulk-service-reason" className="field__label">
              Reason / Change note (optional, recorded in Audit Log)
            </label>
            <input
              id="bulk-service-reason"
              type="text"
              className="input"
              placeholder={
                isDeactivate
                  ? 'e.g. Scheduled maintenance window, deprecating legacy portals'
                  : 'e.g. Maintenance completed, re-enabling production apps'
              }
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          {isDeactivate && (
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
                checked={confirmedImpact}
                onChange={(e) => setConfirmedImpact(e.target.checked)}
                style={{ marginTop: '2px' }}
              />
              <span>
                I understand that users will no longer be able to sign in to{' '}
                {isBulk ? 'these applications' : 'this application'} via AegisID until reactivated.
              </span>
            </label>
          )}

          <div className="modal__footer">
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
            <button
              type="submit"
              className={isDeactivate ? 'btn btn--danger' : 'btn btn--primary'}
              disabled={!canSubmit}
            >
              <FontAwesomeIcon icon={isDeactivate ? ICONS.ban : ICONS.check} />
              <span>
                {isDeactivate
                  ? isBulk
                    ? `Deactivate (${services.length})`
                    : 'Deactivate Service'
                  : isBulk
                    ? `Activate (${services.length})`
                    : 'Activate Service'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}