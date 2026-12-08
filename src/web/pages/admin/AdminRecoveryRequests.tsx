import { useEffect, useMemo, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { usePortal } from '../../context/mock/PortalContext';
import { useAdmin } from '../../context/mock/AdminContext';
import type { RecoveryRequestItem } from '../../context/mock/AdminContext';
import AdminPagination from '../../components/admin/AdminPagination';
import RecoveryDecisionDialog from '../../components/admin/RecoveryDecisionDialog';
import { ICONS } from '../../lib/icons';

type RecoveryStatusFilter = 'ALL' | RecoveryRequestItem['status'];

export default function AdminRecoveryRequests() {
  const { currentTenant } = usePortal();
  const { recoveryRequests, pendingRecoveryCount, resolveRecoveryRequest } = useAdmin();

  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<RecoveryStatusFilter>('ALL');
  const [showPendingOnly, setShowPendingOnly] = useState(false);
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [pendingDecision, setPendingDecision] = useState<{
    request: RecoveryRequestItem;
    decision: 'APPROVED' | 'REJECTED';
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setPendingDecision(null);
    setPage(1);
  }, [currentTenant.id]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recoveryRequests.filter((req) => {
      if (
        q &&
        !req.no.toLowerCase().includes(q) &&
        !req.userName.toLowerCase().includes(q) &&
        !req.uid.toLowerCase().includes(q) &&
        !req.email.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (dateFilter && req.isoDate !== dateFilter) return false;
      if (showPendingOnly && req.status !== 'PENDING') return false;
      if (statusFilter !== 'ALL' && req.status !== statusFilter) return false;
      return true;
    });
  }, [recoveryRequests, searchQuery, dateFilter, statusFilter, showPendingOnly]);

  const paginatedRequests = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredRequests.slice(start, start + pageSize);
  }, [filteredRequests, page, pageSize]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setDateFilter('');
    setStatusFilter('ALL');
    setShowPendingOnly(false);
    setPage(1);
  };

  const handleConfirmDecision = (
    requestId: string,
    decision: 'APPROVED' | 'REJECTED',
    note?: string
  ) => {
    const target = recoveryRequests.find((r) => r.id === requestId);
    resolveRecoveryRequest(requestId, decision, note);
    setPendingDecision(null);

    if (target) {
      setNotice(
        decision === 'APPROVED'
          ? `Approved assisted recovery #${target.no} for ${target.userName} (${target.email}) and logged the event in Audit Log.`
          : `Rejected recovery request #${target.no} for ${target.userName} and logged the event in Audit Log.`
      );
    }
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Recovery Request</h1>
        <p>
          Review and verify assisted account recovery requests in {currentTenant.name} ({pendingRecoveryCount} pending).
        </p>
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
            aria-label="Search recovery requests"
            placeholder="Search by No, user name, UID, or email"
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
            aria-label="Filter by request date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
          />
        </label>

        <label className="filter-control">
          <select
            aria-label="Filter by request status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as RecoveryStatusFilter);
              setPage(1);
            }}
          >
            <option value="ALL">Status: All</option>
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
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
          <label className="row" style={{ gap: 'var(--space-2)', fontSize: '13px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showPendingOnly}
              onChange={(e) => {
                setShowPendingOnly(e.target.checked);
                setPage(1);
              }}
            />
            <span>Show pending requests awaiting review only</span>
          </label>

          <button type="button" className="link-btn" style={{ fontSize: '13px' }} onClick={handleResetFilters}>
            Reset all filters
          </button>
        </div>
      )}

      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>No</th>
              <th>User</th>
              <th>UID</th>
              <th>Email</th>
              <th>Time</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {paginatedRequests.map((req) => (
              <tr key={req.id}>
                <td style={{ fontFamily: 'var(--mono)', fontSize: '13px' }}>{req.no}</td>
                <td>
                  <div style={{ fontWeight: 600 }}>{req.userName}</div>
                  {req.reason && (
                    <div
                      style={{
                        fontSize: '12px',
                        color: 'var(--fg-muted)',
                        maxWidth: '280px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={req.reason}
                    >
                      {req.reason}
                    </div>
                  )}
                </td>
                <td style={{ fontFamily: 'var(--mono)', fontSize: '13px' }}>{req.uid}</td>
                <td style={{ fontSize: '13px', color: 'var(--fg-muted)' }}>{req.email}</td>
                <td style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: 'var(--fg-muted)' }}>
                  {req.time}
                </td>
                <td>
                  {req.status === 'PENDING' ? (
                    <div className="row" style={{ gap: 'var(--space-2)' }}>
                      <button
                        type="button"
                        className="btn btn--accept"
                        onClick={() => setPendingDecision({ request: req, decision: 'APPROVED' })}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="btn btn--reject-outline"
                        aria-label={`Reject recovery request ${req.no}`}
                        title="Reject request"
                        onClick={() => setPendingDecision({ request: req, decision: 'REJECTED' })}
                      >
                        Reject
                      </button>
                    </div>
                  ) : req.status === 'APPROVED' ? (
                    <span className="status-pill status-pill--success">Approved</span>
                  ) : (
                    <span className="status-pill status-pill--danger">Rejected</span>
                  )}
                </td>
              </tr>
            ))}

            {paginatedRequests.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', color: 'var(--fg-muted)', padding: 'var(--space-6)' }}>
                  No recovery requests match your current search or filter criteria.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminPagination
        totalItems={filteredRequests.length}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

      <RecoveryDecisionDialog
        request={pendingDecision?.request ?? null}
        decision={pendingDecision?.decision ?? null}
        onCancel={() => setPendingDecision(null)}
        onConfirm={handleConfirmDecision}
      />
    </div>
  );
}