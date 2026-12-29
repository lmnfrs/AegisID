import { useMemo, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useSessionMe } from '../../context/sessionMe';
import { AUDIT_ACTION_LABELS, useActivityEvents } from '../../hooks/useActivityEvents';
import type { ActivityEvent } from '../../hooks/useActivityEvents';
import AdminPagination from '../../components/admin/AdminPagination';
import EventDetailDrawer from '../../components/admin/EventDetailDrawer';
import { ICONS } from '../../lib/icons';

function escapeCsvCell(value: string): string {
  // Spreadsheet applications may ignore leading whitespace and controls before a formula.
  const safe = /^[\s\p{Cc}]/u.test(value) || /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadAuditCsv(entries: ActivityEvent[], tenantSlug: string) {
  const headers = [
    'ID', 'Action', 'Status', 'Actor', 'Actor ID', 'Subject ID', 'Time (UTC)',
    'Service', 'Country', 'Passkey', 'Authenticator', 'IP', 'User-Agent',
  ];
  const rows = entries.map((entry) => [
    entry.id,
    AUDIT_ACTION_LABELS[entry.kind],
    'Success',
    entry.actorName ?? '',
    entry.actorUserId ?? '',
    entry.subjectUserId ?? '',
    new Date(entry.createdAt).toISOString(),
    entry.serviceName ?? entry.serviceId ?? '',
    entry.country ?? '',
    entry.passkeyName ?? '',
    entry.authenticatorAttachment ?? '',
    entry.ipAddress ?? '',
    entry.userAgent ?? '',
  ].map(escapeCsvCell).join(','));
  const content = [headers.join(','), ...rows].join('\n');
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `aegisid-audit-${tenantSlug}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function AdminAuditLog() {
  const { tenantName, tenantSlug } = useSessionMe();
  const [search, setSearch] = useState('');
  const [date, setDate] = useState('');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [sort, setSort] = useState('newest');
  const [advanced, setAdvanced] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selected, setSelected] = useState<ActivityEvent[]>([]);
  const [active, setActive] = useState<ActivityEvent | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const params = useMemo(() => {
    const result = new URLSearchParams({ page: String(page), pageSize: String(pageSize), sort });
    if (search.trim()) result.set('q', search.trim());
    if (date) result.set('date', date);
    if (status) result.set('status', status);
    if (kind) result.set('kind', kind);
    return result;
  }, [page, pageSize, sort, search, date, status, kind]);
  const { data, loading, error, retry } = useActivityEvents('/api/v1/admin/audit', params);
  const events = data?.events ?? [];
  const allSelected = events.length > 0 && events.every((event) => selected.some((item) => item.id === event.id));

  const togglePage = () => {
    setSelected((previous) => {
      const otherPages = previous.filter((item) => !events.some((event) => event.id === item.id));
      return allSelected ? otherPages : [...otherPages, ...events];
    });
  };

  const toggleRow = (event: ActivityEvent) => {
    setSelected((previous) => previous.some((item) => item.id === event.id)
      ? previous.filter((item) => item.id !== event.id)
      : [...previous, event]);
  };

  const resetFilters = () => {
    setSearch('');
    setDate('');
    setStatus('');
    setKind('');
    setSort('newest');
    setPage(1);
  };

  const exportSelected = () => {
    downloadAuditCsv(selected, tenantSlug);
    setNotice(`Exported ${selected.length} audit log event(s) to CSV.`);
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Audit Log</h1>
        <p>Security and administrative events scoped to {tenantName}.</p>
      </div>

      {notice && (
        <div className="alert alert--success" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{notice}</span>
          <button type="button" className="btn" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}

      <div className="admin-toolbar">
        <div className="admin-search">
          <FontAwesomeIcon icon={ICONS.search} className="admin-search__icon" />
          <input
            type="text"
            className="input"
            aria-label="Search audit logs"
            placeholder="Search events"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <label className="filter-control">
          <input
            type="date"
            aria-label="Filter by event date (UTC)"
            value={date}
            onChange={(e) => { setDate(e.target.value); setPage(1); }}
          />
        </label>
        <label className="filter-control">
          <select
            aria-label="Filter by event status"
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          >
            <option value="">Status: All</option>
            <option value="success">Success</option>
            <option value="failed">Failed</option>
          </select>
        </label>
        <button type="button" className="btn btn--primary" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
          <FontAwesomeIcon icon={ICONS.filter} />
          <span>Filter</span>
        </button>
      </div>

      {advanced && (
        <div className="admin-subfilter">
          <div className="row" style={{ gap: 'var(--space-3)' }}>
            <span style={{ fontSize: '13px', fontWeight: 600 }}>Action Type:</span>
            <label className="filter-control">
              <select
                aria-label="Filter by action type"
                value={kind}
                onChange={(e) => { setKind(e.target.value); setPage(1); }}
              >
                <option value="">All actions</option>
                <option value="sign_in">Sign in</option>
                <option value="oidc_authorized">OIDC authorized</option>
                <option value="oidc_client_registered">OIDC client registered</option>
                <option value="oidc_client_updated">App updated</option>
                <option value="oidc_client_disabled">App disabled</option>
                <option value="oidc_client_enabled">App enabled</option>
                <option value="passkey_recovered">Passkey recovered</option>
                <option value="user_created">User created</option>
                <option value="user_invited">User invited</option>
                <option value="user_enrolled">User enrolled</option>
                <option value="recovery_issued">Recovery issued</option>
                <option value="recovery_cancelled">Recovery cancelled</option>
                <option value="user_suspended">User disabled</option>
                <option value="user_reactivated">User enabled</option>
                <option value="admin_granted">Admin role granted</option>
                <option value="admin_revoked">Admin role revoked</option>
                <option value="tenant_contact_updated">Contact details updated</option>
              </select>
            </label>
            <label className="filter-control">
              <select
                aria-label="Sort events"
                value={sort}
                onChange={(e) => { setSort(e.target.value); setPage(1); }}
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </select>
            </label>
          </div>
          <button type="button" className="link-btn" onClick={resetFilters}>Reset all filters</button>
        </div>
      )}

      {selected.length > 0 && (
        <div className="admin-bulk-bar" role="region" aria-label="Audit log export actions">
          <div className="admin-bulk-bar__info">Selected <b>{selected.length}</b> event(s)</div>
          <div className="admin-bulk-bar__actions">
            <button type="button" className="btn btn--primary" onClick={exportSelected}>
              <FontAwesomeIcon icon={ICONS.activity} />
              <span>Export CSV ({selected.length})</span>
            </button>
            <button type="button" className="btn" onClick={() => setSelected([])}>Clear</button>
          </div>
        </div>
      )}

      {error && (
        <div className="alert" role="alert">
          Could not load audit events. <button type="button" className="link-btn" onClick={retry}>Retry</button>
        </div>
      )}

      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th style={{ width: '44px' }}>
                <input type="checkbox" aria-label="Select all audit events on this page" checked={allSelected} onChange={togglePage} />
              </th>
              <th>Event ID</th>
              <th>Action</th>
              <th>Status</th>
              <th>Actor</th>
              <th>Time</th>
              <th>More info</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Select event ${event.id}`}
                    checked={selected.some((item) => item.id === event.id)}
                    onChange={() => toggleRow(event)}
                  />
                </td>
                <td style={{ fontFamily: 'var(--mono)', fontSize: '13px' }}>{event.id}</td>
                <td style={{ fontWeight: 500 }}>{AUDIT_ACTION_LABELS[event.kind]}</td>
                <td><span style={{ color: 'var(--success)', fontWeight: 600 }}>Success</span></td>
                <td>{event.actorName ?? 'Unavailable'}</td>
                <td style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: 'var(--fg-muted)' }}>
                  {new Date(event.createdAt).toLocaleString()}
                </td>
                <td>
                  <button type="button" className="admin-action-link" onClick={() => setActive(event)}>
                    <span>More info</span>
                    <FontAwesomeIcon icon={ICONS.arrowRight} />
                  </button>
                </td>
              </tr>
            ))}
            {events.length === 0 && (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: 'var(--fg-muted)', padding: 'var(--space-6)' }}>
                  {loading ? 'Loading audit events…' : error ? 'Audit events unavailable.' : 'No audit events match your filters.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminPagination
        windowPages
        totalItems={data?.total ?? 0}
        page={data?.page ?? page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
      <EventDetailDrawer entry={active} tenantName={tenantName} tenantSlug={tenantSlug} onClose={() => setActive(null)} />
    </div>
  );
}
