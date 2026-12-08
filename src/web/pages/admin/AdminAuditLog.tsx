import { useEffect, useMemo, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { usePortal } from '../../context/mock/PortalContext';
import { useAdmin } from '../../context/mock/AdminContext';
import type { AuditLogEntry } from '../../context/mock/AdminContext';
import AdminPagination from '../../components/admin/AdminPagination';
import EventDetailDrawer from '../../components/admin/EventDetailDrawer';
import { ICONS } from '../../lib/icons';

type AuditStatusFilter = 'ALL' | AuditLogEntry['status'];

function escapeCsvCell(value: string): string {
  // Chống CSV Formula Injection khi mở bằng Excel
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadAuditCsv(entries: AuditLogEntry[], tenantSlug: string) {
  const headers = ['No', 'Action', 'Status', 'Actor', 'Actor ID', 'Target', 'Time', 'IP', 'User-Agent', 'Detail'];
  const rows = entries.map((e) =>
    [e.no, e.action, e.status, e.actor, e.actorId, e.target, e.time, e.ip, e.userAgent, e.detail]
      .map(escapeCsvCell)
      .join(',')
  );
  const csvContent = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `aegisid-audit-${tenantSlug}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function AdminAuditLog() {
  const { currentTenant } = usePortal();
  const { auditLogs } = useAdmin();

  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<AuditStatusFilter>('ALL');
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [selectedNos, setSelectedNos] = useState<string[]>([]);
  const [activeEntryNo, setActiveEntryNo] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Reset trạng thái khi đổi Tenant
  useEffect(() => {
    setSelectedNos([]);
    setActiveEntryNo(null);
    setActionFilter('ALL');
    setPage(1);
  }, [currentTenant.id]);

  // Tự gom danh sách Action hiện có để lọc
  const availableActions = useMemo(
    () => Array.from(new Set(auditLogs.map((log) => log.action))).sort(),
    [auditLogs]
  );

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (
        q &&
        !log.no.toLowerCase().includes(q) &&
        !log.action.toLowerCase().includes(q) &&
        !log.actor.toLowerCase().includes(q) &&
        !log.target.toLowerCase().includes(q) &&
        !log.ip.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (dateFilter && log.isoDate !== dateFilter) return false;
      if (statusFilter !== 'ALL' && log.status !== statusFilter) return false;
      if (actionFilter !== 'ALL' && log.action !== actionFilter) return false;
      return true;
    });
  }, [auditLogs, searchQuery, dateFilter, statusFilter, actionFilter]);

  const paginatedLogs = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, page, pageSize]);

  const activeEntry = useMemo(
    () => auditLogs.find((log) => log.no === activeEntryNo) ?? null,
    [auditLogs, activeEntryNo]
  );

  const selectedEntries = useMemo(() => {
    const noSet = new Set(selectedNos);
    return auditLogs.filter((log) => noSet.has(log.no));
  }, [auditLogs, selectedNos]);

  const allOnPageSelected =
    paginatedLogs.length > 0 && paginatedLogs.every((log) => selectedNos.includes(log.no));

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      const pageNos = new Set(paginatedLogs.map((log) => log.no));
      setSelectedNos((prev) => prev.filter((no) => !pageNos.has(no)));
    } else {
      const merged = new Set([...selectedNos, ...paginatedLogs.map((log) => log.no)]);
      setSelectedNos(Array.from(merged));
    }
  };

  const toggleSelectRow = (eventNo: string) => {
    setSelectedNos((prev) =>
      prev.includes(eventNo) ? prev.filter((no) => no !== eventNo) : [...prev, eventNo]
    );
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setDateFilter('');
    setStatusFilter('ALL');
    setActionFilter('ALL');
    setPage(1);
  };

  const handleExportSelected = () => {
    if (selectedEntries.length === 0) return;
    downloadAuditCsv(selectedEntries, currentTenant.slug);
    setNotice(`Exported ${selectedEntries.length} audit log event(s) to CSV.`);
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Audit Log</h1>
        <p>Immutable security and administrative event trail scoped to {currentTenant.name}.</p>
      </div>

      {notice && (
        <div className="alert alert--success" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="row" style={{ gap: 'var(--space-2)', fontSize: '13px' }}>
            <FontAwesomeIcon icon={ICONS.check} />
            <span>{notice}</span>
          </div>
          <button type="button" className="btn" style={{ minHeight: '30px' }} onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="admin-toolbar">
        <div className="admin-search">
          <FontAwesomeIcon icon={ICONS.search} className="admin-search__icon" />
          <input
            type="text"
            className="input"
            aria-label="Search audit logs"
            placeholder="Search by No, action, actor, target, or IP"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <label className="filter-control">
          <input
            type="date"
            aria-label="Filter by event date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
          />
        </label>

        <label className="filter-control">
          <select
            aria-label="Filter by event status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as AuditStatusFilter);
              setPage(1);
            }}
          >
            <option value="ALL">Status: All</option>
            <option value="SUCCESS">Success</option>
            <option value="FAILED">Failed</option>
          </select>
        </label>

        <button
          type="button"
          className="btn btn--primary"
          aria-expanded={showAdvancedFilter}
          onClick={() => setShowAdvancedFilter((prev) => !prev)}
        >
          <FontAwesomeIcon icon={ICONS.filter} />
          <span>Filter</span>
        </button>
      </div>

      {showAdvancedFilter && (
        <div className="admin-subfilter">
          <div className="row" style={{ gap: 'var(--space-3)' }}>
            <span style={{ fontSize: '13px', fontWeight: 600 }}>Action Type:</span>
            <label className="filter-control">
              <select
                aria-label="Filter by action type"
                value={actionFilter}
                onChange={(e) => {
                  setActionFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="ALL">All actions</option>
                {availableActions.map((action) => (
                  <option key={action} value={action}>
                    {action}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <button type="button" className="link-btn" style={{ fontSize: '13px' }} onClick={handleResetFilters}>
            Reset all filters
          </button>
        </div>
      )}

      {selectedNos.length > 0 && (
        <div className="admin-bulk-bar" role="region" aria-label="Audit log export actions">
          <div className="admin-bulk-bar__info">
            <span>
              Selected <b>{selectedNos.length}</b> event(s)
            </span>
          </div>

          <div className="admin-bulk-bar__actions">
            <button
              type="button"
              className="btn btn--primary"
              style={{ minHeight: '34px', fontSize: '13px' }}
              onClick={handleExportSelected}
            >
              <FontAwesomeIcon icon={ICONS.activity} />
              <span>Export CSV ({selectedNos.length})</span>
            </button>

            <button
              type="button"
              className="btn"
              style={{ minHeight: '34px', fontSize: '13px' }}
              onClick={() => setSelectedNos([])}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th style={{ width: '44px' }}>
                <input
                  type="checkbox"
                  aria-label="Select all audit events on this page"
                  checked={allOnPageSelected}
                  onChange={toggleSelectAllOnPage}
                />
              </th>
              <th>No</th>
              <th>Action</th>
              <th>Status</th>
              <th>Actor</th>
              <th>Time</th>
              <th>More info</th>
            </tr>
          </thead>
          <tbody>
            {paginatedLogs.map((log) => (
              <tr key={`${log.no}-${log.time}`}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Select event ${log.no}`}
                    checked={selectedNos.includes(log.no)}
                    onChange={() => toggleSelectRow(log.no)}
                  />
                </td>
                <td style={{ fontFamily: 'var(--mono)', fontSize: '13px' }}>{log.no}</td>
                <td style={{ fontWeight: 500 }}>{log.action}</td>
                <td>
                  <span
                    style={{
                      fontWeight: 600,
                      color: log.status === 'SUCCESS' ? 'var(--success)' : 'var(--danger)',
                    }}
                  >
                    {log.status === 'SUCCESS' ? 'Success' : 'Failed'}
                  </span>
                </td>
                <td>{log.actor}</td>
                <td style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: 'var(--fg-muted)' }}>
                  {log.time}
                </td>
                <td>
                  <button
                    type="button"
                    className="admin-action-link"
                    onClick={() => setActiveEntryNo(log.no)}
                  >
                    <span>More info</span>
                    <FontAwesomeIcon icon={ICONS.arrowRight} />
                  </button>
                </td>
              </tr>
            ))}

            {paginatedLogs.length === 0 && (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: 'var(--fg-muted)', padding: 'var(--space-6)' }}>
                  No audit log events match your current search or filter criteria.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminPagination
        totalItems={filteredLogs.length}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

      <EventDetailDrawer
        entry={activeEntry}
        tenantName={currentTenant.name}
        tenantSlug={currentTenant.slug}
        onClose={() => setActiveEntryNo(null)}
      />
    </div>
  );
}