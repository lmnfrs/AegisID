import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useSessionMe } from '../../context/sessionMe';
import EditContactDialog from '../../components/dash/EditContactDialog';
import { ICONS } from '../../lib/icons';
import { fetchContact } from '../../lib/tenantContact';
import type { SaveContactResult, TenantContact } from '../../lib/tenantContact';

const EMPTY_MESSAGE = 'Your organization has not added contact details yet. Contact your administrator.';

// Only https links are clickable. Anything else is shown as plain text.
function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function ContactRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gap: 'var(--space-1)', minWidth: 0 }}>
      <div className="profile-info-field__label">{label}</div>
      <div className="profile-info-field__value" style={{ fontSize: '15px', overflowWrap: 'anywhere', minWidth: 0 }}>
        {children}
      </div>
    </div>
  );
}

export default function DashContact() {
  const { role, tenantSlug } = useSessionMe();
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{ key: string; contact: TenantContact | null } | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const key = `${tenantSlug}:${attempt}`;
  const result = settled?.key === key ? settled : null;
  const contact = result?.contact ?? null;

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const loaded = await fetchContact(tenantSlug, controller.signal);
        if (!controller.signal.aborted) setSettled({ key, contact: loaded });
      } catch {
        if (!controller.signal.aborted) setSettled({ key, contact: null });
      }
    }

    const timer = window.setTimeout(() => void load(), 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [tenantSlug, key]);

  const openDialog = () => {
    setNotice(null);
    setIsDialogOpen(true);
  };

  const handleSaved = (saved: SaveContactResult) => {
    setIsDialogOpen(false);
    setSettled({ key, contact: saved.contact });
    setNotice(saved.changed ? 'Contact details saved.' : 'No changes to save.');
  };

  const hasAnyValue = contact !== null && (contact.email || contact.phone || contact.url || contact.note);
  const phoneDigits = contact?.phone?.replace(/[^+\d]/g, '') ?? '';

  let body: ReactNode;
  if (!result) {
    body = <p role="status" style={{ margin: 0, color: 'var(--fg-muted)' }}>Loading contact details…</p>;
  } else if (!contact) {
    body = (
      <div role="alert" className="alert alert--error" style={{ fontSize: '13px' }}>
        <span>Could not load contact details. </span>
        <button type="button" className="link-btn" onClick={() => setAttempt((value) => value + 1)}>
          Retry
        </button>
      </div>
    );
  } else if (!hasAnyValue) {
    body = <p style={{ margin: 0, color: 'var(--fg-muted)' }}>{EMPTY_MESSAGE}</p>;
  } else {
    body = (
      <div className="stack">
        {contact.email && (
          <ContactRow label="Support email">
            <a href={`mailto:${encodeURIComponent(contact.email).replace(/%40/g, '@')}`}>{contact.email}</a>
          </ContactRow>
        )}
        {contact.phone && (
          <ContactRow label="Phone number">
            {phoneDigits ? <a href={`tel:${phoneDigits}`}>{contact.phone}</a> : contact.phone}
          </ContactRow>
        )}
        {contact.url && (
          <ContactRow label="Web link">
            {isHttpsUrl(contact.url) ? (
              <a href={contact.url} target="_blank" rel="noopener noreferrer">
                {contact.url}
              </a>
            ) : (
              contact.url
            )}
          </ContactRow>
        )}
        {contact.note && (
          <ContactRow label="Note">
            <span style={{ display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{contact.note}</span>
          </ContactRow>
        )}
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Contact Us</h1>
        <p>Contact your Tenant Administrator for identity verification or assisted recovery.</p>
      </div>

      {notice && (
        <div
          className="alert alert--success"
          role="status"
          style={{ justifyContent: 'space-between', alignItems: 'center' }}
        >
          <div className="row" style={{ gap: 'var(--space-2)', fontSize: '13px' }}>
            <FontAwesomeIcon icon={ICONS.check} />
            <span>{notice}</span>
          </div>
          <button type="button" className="btn" style={{ minHeight: '30px' }} onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <section className="card" style={{ marginBottom: 0 }}>
        {body}

        {role === 'admin' && contact && (
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 'var(--space-4)' }}>
            <button type="button" className="btn" onClick={openDialog}>
              <FontAwesomeIcon icon={ICONS.edit} />
              <span>Edit</span>
            </button>
          </div>
        )}
      </section>

      {isDialogOpen && contact && (
        <EditContactDialog
          tenantSlug={tenantSlug}
          contact={contact}
          onClose={() => setIsDialogOpen(false)}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
