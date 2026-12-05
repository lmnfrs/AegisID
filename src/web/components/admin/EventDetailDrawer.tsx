import { useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { AuditLogEntry } from '../../context/mock/AdminContext';
import { ICONS } from '../../lib/icons';

interface EventDetailDrawerProps {
  entry: AuditLogEntry | null;
  tenantName: string;
  tenantSlug: string;
  onClose: () => void;
}

export default function EventDetailDrawer({
  entry,
  tenantName,
  tenantSlug,
  onClose,
}: EventDetailDrawerProps) {
  const [copiedNo, setCopiedNo] = useState(false);

  if (!entry) return null;

  const handleCopyEventNo = async () => {
    try {
      await navigator.clipboard.writeText(entry.no);
      setCopiedNo(true);
      window.setTimeout(() => setCopiedNo(false), 2000);
    } catch {
      // 
    }
  };

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer">
        <div className="drawer__header">
          <div>
            <div className="row" style={{ gap: 'var(--space-2)' }}>
              <h2 id="audit-detail-title" style={{ fontSize: '18px', fontWeight: 700 }}>
                {entry.action}
              </h2>
              <span
                className={`status-pill ${
                  entry.status === 'SUCCESS' ? 'status-pill--success' : 'status-pill--danger'
                }`}
              >
                {entry.status === 'SUCCESS' ? 'Success' : 'Failed'}
              </span>
            </div>
            <div style={{ fontSize: '13px', color: 'var(--fg-muted)', marginTop: '4px' }}>
              Event #{entry.no} &bull; {entry.time}
            </div>
          </div>

          <button type="button" className="inline-icon-btn" aria-label="Close drawer" onClick={onClose}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="drawer__section">
          <div className="portal-card__eyebrow" style={{ marginBottom: 'var(--space-2)' }}>
            Event Metadata
          </div>

          <div className="drawer__kv">
            <span className="drawer__kv-label">Event No</span>
            <span className="row" style={{ gap: '6px' }}>
              <code className="drawer__kv-value" style={{ fontFamily: 'var(--mono)' }}>
                #{entry.no}
              </code>
              <button
                type="button"
                className="inline-icon-btn"
                aria-label="Copy Event No"
                onClick={handleCopyEventNo}
              >
                <FontAwesomeIcon icon={copiedNo ? ICONS.check : ICONS.copy} />
              </button>
            </span>
          </div>

          <div className="drawer__kv">
            <span className="drawer__kv-label">Tenant Scope</span>
            <span className="drawer__kv-value">
              {tenantName} (<code>{tenantSlug}</code>)
            </span>
          </div>

          <div className="drawer__kv">
            <span className="drawer__kv-label">Timestamp</span>
            <span className="drawer__kv-value" style={{ fontFamily: 'var(--mono)' }}>
              {entry.time}
            </span>
          </div>
        </div>
        
        <div className="drawer__section">
          <div className="portal-card__eyebrow" style={{ marginBottom: 'var(--space-2)' }}>
            Actor &amp; Target
          </div>

          <div className="drawer__kv">
            <span className="drawer__kv-label">Actor</span>
            <span className="drawer__kv-value">{entry.actor}</span>
          </div>

          <div className="drawer__kv">
            <span className="drawer__kv-label">Actor ID</span>
            <code className="drawer__kv-value" style={{ fontFamily: 'var(--mono)' }}>
              {entry.actorId}
            </code>
          </div>

          <div className="drawer__kv">
            <span className="drawer__kv-label">Target</span>
            <code className="drawer__kv-value" style={{ fontFamily: 'var(--mono)' }}>
              {entry.target}
            </code>
          </div>
        </div>

        <div className="drawer__section">
          <div className="portal-card__eyebrow" style={{ marginBottom: 'var(--space-2)' }}>
            Client Context
          </div>

          <div className="drawer__kv">
            <span className="drawer__kv-label">IP Address</span>
            <code className="drawer__kv-value" style={{ fontFamily: 'var(--mono)' }}>
              {entry.ip}
            </code>
          </div>

          <div className="drawer__kv">
            <span className="drawer__kv-label">User-Agent</span>
            <span className="drawer__kv-value">{entry.userAgent}</span>
          </div>
        </div>
        
        <div className="drawer__section">
          <div className="portal-card__eyebrow" style={{ marginBottom: 'var(--space-2)' }}>
            Event Detail
          </div>
          <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.5, color: 'var(--fg)' }}>
            {entry.detail}
          </p>
        </div>

        <div className="drawer__footer">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}