import { useMemo, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { usePortal } from '../../context/PortalContext';
import type { ActivityItem } from '../../context/PortalContext';
import { ICONS } from '../../lib/icons';

type CategoryFilter = 'ALL' | ActivityItem['category'];
type StatusFilter = 'ALL' | ActivityItem['status'];
type SortOrder = 'newest' | 'oldest';

function toSortableKey(item: ActivityItem): string {
  const timePart = item.timestamp.split(' ')[0] ?? '00:00';
  return `${item.isoDate}T${timePart}`;
}

export default function AccountActivity() {
  const { currentTenant } = usePortal();

  const [dateFilter, setDateFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');

  const hasActiveFilters = Boolean(dateFilter) || categoryFilter !== 'ALL' || statusFilter !== 'ALL';

  const filteredActivities = useMemo(() => {
    const matched = currentTenant.activities.filter((item) => {
      if (dateFilter && item.isoDate !== dateFilter) return false;
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      return true;
    });

    return [...matched].sort((a, b) => {
      const keyA = toSortableKey(a);
      const keyB = toSortableKey(b);
      return sortOrder === 'newest' ? keyB.localeCompare(keyA) : keyA.localeCompare(keyB);
    });
  }, [currentTenant.activities, dateFilter, categoryFilter, statusFilter, sortOrder]);

  const handleResetFilters = () => {
    setDateFilter('');
    setCategoryFilter('ALL');
    setStatusFilter('ALL');
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Activity Log</h1>
        <p>Review recent sign-ins and security events for your account in {currentTenant.name}.</p>
      </div>

      <div className="activity-toolbar">
        <div className="activity-filters">
          <label className="filter-control">
            <input
              type="date"
              aria-label="Filter by date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </label>

          <label className="filter-control">
            <span style={{ color: 'var(--fg-muted)' }}>Activity:</span>
            <select
              aria-label="Filter by activity type"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
            >
              <option value="ALL">All</option>
              <option value="SIGN_IN">Sign in</option>
              <option value="PASSKEY">Passkey</option>
              <option value="TOTP">TOTP</option>
            </select>
          </label>

          <label className="filter-control">
            <span style={{ color: 'var(--fg-muted)' }}>Status:</span>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            >
              <option value="ALL">All</option>
              <option value="SUCCESS">Success</option>
              <option value="FAIL">Fail</option>
            </select>
          </label>

          {hasActiveFilters && (
            <button
              type="button"
              className="link-btn"
              style={{ fontSize: '13px', marginLeft: '4px' }}
              onClick={handleResetFilters}
            >
              Clear filters
            </button>
          )}
        </div>

        <div className="row" style={{ gap: 'var(--space-2)', fontSize: '13px' }}>
          <span style={{ color: 'var(--fg-muted)' }}>Sort by</span>
          <label className="filter-control">
            <select
              aria-label="Sort activities by date"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
            >
              <option value="newest">Date (Newest)</option>
              <option value="oldest">Date (Oldest)</option>
            </select>
          </label>
        </div>
      </div>

      <div className="stack" style={{ gap: 'var(--space-3)' }}>
        {filteredActivities.map((item) => (
          <div key={item.id} className="activity-card">
            <div>
              <div className="activity-card__title">{item.title}</div>
              <div className="activity-card__sub">
                {item.device} &bull; {item.location}
              </div>
            </div>

            <div className="activity-card__right">
              <span className="activity-card__time">{item.timestamp}</span>
              <span
                className={`activity-card__status ${
                  item.status === 'SUCCESS'
                    ? 'activity-card__status--success'
                    : 'activity-card__status--fail'
                }`}
              >
                {item.status === 'SUCCESS' ? 'Success' : 'Fail'}
              </span>
            </div>
          </div>
        ))}

        {filteredActivities.length === 0 && (
          <div className="card" style={{ textAlign: 'center', color: 'var(--fg-muted)', marginBottom: 0 }}>
            No matching activity records found for the selected filters.
          </div>
        )}
      </div>
    </div>
  );
}