import { useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { AUDIT_ACTION_LABELS } from '../../hooks/useActivityEvents';
import type { ActivityEvent } from '../../hooks/useActivityEvents';
import { ICONS } from '../../lib/icons';

interface EventDetailDrawerProps {
  entry: ActivityEvent | null;
  tenantName: string;
  tenantSlug: string;
  onClose: () => void;
}

function DetailFields({ fields }: { fields: [string, string][] }) {
  return fields.map(([label, value]) => (
    <div className="drawer__kv" key={label}>
      <span className="drawer__kv-label">{label}</span>
      <span className="drawer__kv-value">{value}</span>
    </div>
  ));
}

export default function EventDetailDrawer({ entry, tenantName, tenantSlug, onClose }: EventDetailDrawerProps) {
  const [copied, setCopied] = useState(false);
  if (!entry) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(entry.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable.
    }
  };

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-detail-title"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="drawer">
        <div className="drawer__header">
          <div>
            <div className="row" style={{ gap: 'var(--space-2)' }}>
              <h2 id="audit-detail-title" style={{ fontSize: '18px', fontWeight: 700 }}>
                {AUDIT_ACTION_LABELS[entry.kind]}
              </h2>
              <span className="status-pill status-pill--success">Success</span>
            </div>
            <div style={{ fontSize: '13px', color: 'var(--fg-muted)', marginTop: '4px' }}>
              {entry.id} &bull; {new Date(entry.createdAt).toLocaleString()}
            </div>
          </div>
          <button type="button" className="inline-icon-btn" aria-label="Close drawer" onClick={onClose}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="drawer__section">
          <div className="portal-card__eyebrow" style={{ marginBottom: 'var(--space-2)' }}>Event Metadata</div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Event ID</span>
            <span className="row" style={{ gap: '6px' }}>
              <code className="drawer__kv-value">{entry.id}</code>
              <button type="button" className="inline-icon-btn" aria-label="Copy event ID" onClick={handleCopy}>
                <FontAwesomeIcon icon={copied ? ICONS.check : ICONS.copy} />
              </button>
            </span>
          </div>
          <DetailFields fields={[
            ['Tenant Scope', `${tenantName} (${tenantSlug})`],
            ['Timestamp', new Date(entry.createdAt).toLocaleString()],
          ]} />
        </div>

        <div className="drawer__section">
          <div className="portal-card__eyebrow" style={{ marginBottom: 'var(--space-2)' }}>Actor &amp; Target</div>
          <DetailFields fields={[
            ['Actor', entry.actorName ?? 'Unavailable'],
            ['Actor ID', entry.actorUserId ?? 'Unavailable'],
            ['Subject ID', entry.subjectUserId ?? 'Unavailable'],
            ['Service', entry.serviceName ?? entry.serviceId ?? 'Unavailable'],
          ]} />
        </div>

        <div className="drawer__section">
          <div className="portal-card__eyebrow" style={{ marginBottom: 'var(--space-2)' }}>Client Context</div>
          <DetailFields fields={[
            ['Country', entry.country ?? 'Unavailable'],
            ['Passkey', entry.passkeyName ?? 'Unavailable'],
            ['Authenticator', entry.authenticatorAttachment ?? 'Unavailable'],
            ['IP Address', entry.ipAddress ?? 'Not recorded'],
            ['User-Agent', entry.userAgent ?? 'Not recorded'],
          ]} />
        </div>

        <div className="drawer__footer">
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
