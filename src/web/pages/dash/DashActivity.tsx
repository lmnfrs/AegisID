import { useState } from 'react';
import AdminPagination from '../../components/admin/AdminPagination';
import { useSessionMe } from '../../context/sessionMe';
import { useActivityEvents } from '../../hooks/useActivityEvents';
import type { ActivityEvent } from '../../hooks/useActivityEvents';

type KindFilter = '' | 'sign_in' | 'oidc_authorized';
type StatusFilter = '' | 'success' | 'failed';

function eventTitle(event: ActivityEvent): string {
  if (event.kind === 'sign_in') return 'Signed in';
  return `Authorized ${event.serviceName || event.serviceId || 'service'}`;
}

export default function DashActivity() {
  const { tenantName } = useSessionMe();
  const [date, setDate] = useState('');
  const [kind, setKind] = useState<KindFilter>('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), sort });
  if (date) params.set('date', date);
  if (kind) params.set('kind', kind);
  if (status) params.set('status', status);
  const { data, loading, error, retry } = useActivityEvents('/api/v1/dash/activity', params);

  function resetFilters() {
    setDate('');
    setKind('');
    setStatus('');
    setPage(1);
  }

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Activity Log</h1>
        <p>Review recent sign-ins and security events for your account in {tenantName}.</p>
      </div>
      <div className="activity-toolbar">
        <div className="activity-filters">
          <label className="filter-control">
            <input type="date" aria-label="Filter by date (UTC)" value={date} onChange={(e) => { setDate(e.target.value); setPage(1); }} />
          </label>
          <label className="filter-control">
            <span style={{ color: 'var(--fg-muted)' }}>Activity:</span>
            <select aria-label="Filter by activity type" value={kind} onChange={(e) => { setKind(e.target.value as KindFilter); setPage(1); }}>
              <option value="">All</option>
              <option value="sign_in">Sign in</option>
              <option value="oidc_authorized">Service authorization</option>
            </select>
          </label>
          <label className="filter-control">
            <span style={{ color: 'var(--fg-muted)' }}>Status:</span>
            <select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value as StatusFilter); setPage(1); }}>
              <option value="">All</option>
              <option value="success">Success</option>
              <option value="failed">Failed</option>
            </select>
          </label>
          {(date || kind || status) && <button type="button" className="link-btn" onClick={resetFilters}>Clear filters</button>}
        </div>
        <div className="row" style={{ gap: 'var(--space-2)', fontSize: '13px' }}>
          <span style={{ color: 'var(--fg-muted)' }}>Sort by</span>
          <label className="filter-control">
            <select aria-label="Sort activities by date" value={sort} onChange={(e) => { setSort(e.target.value as 'newest' | 'oldest'); setPage(1); }}>
              <option value="newest">Date (Newest)</option>
              <option value="oldest">Date (Oldest)</option>
            </select>
          </label>
        </div>
      </div>
      <div className="stack" style={{ gap: 'var(--space-3)' }}>
        {data?.events.map((event) => {
          const details = [event.passkeyName, event.authenticatorAttachment === 'platform' ? 'Built-in authenticator' : event.authenticatorAttachment === 'cross-platform' ? 'External authenticator' : null, event.country].filter(Boolean);
          const timestamp = new Date(event.createdAt);
          return (
            <div key={event.id} className="activity-card">
              <div>
                <div className="activity-card__title">{eventTitle(event)}</div>
                {details.length > 0 && <div className="activity-card__sub">{details.join(' · ')}</div>}
              </div>
              <div className="activity-card__right">
                <span className="activity-card__time">{Number.isFinite(timestamp.getTime()) ? timestamp.toLocaleString() : 'Date unavailable'}</span>
                <span className="activity-card__status activity-card__status--success">Success</span>
              </div>
            </div>
          );
        })}
        {(loading || error || data?.events.length === 0) && (
          <div className="card" style={{ textAlign: 'center', color: 'var(--fg-muted)', marginBottom: 0 }}>
            {loading ? <span role="status">Loading activity…</span> : error ? <span role="alert">Could not load activity. <button type="button" className="link-btn" onClick={retry}>Retry</button></span> : 'No matching activity records found.'}
          </div>
        )}
      </div>
      {data && <AdminPagination windowPages totalItems={data.total} page={data.page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} />}
    </div>
  );
}
