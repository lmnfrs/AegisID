import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useSessionMe } from "../../context/sessionMe";
import AdminPagination from "../../components/admin/AdminPagination";
import RecoveryRequests from "../../components/admin/RecoveryRequests";
import { cancelAdminRecovery, loadAdminRecoveries } from "../../lib/adminRecoveries";
import type {
  AdminRecoveriesResult,
  AdminRecoveryItem,
  AdminRecoveryStatus,
} from "../../lib/adminRecoveries";
import { ICONS } from "../../lib/icons";

const STATUS_LABELS: Record<AdminRecoveryStatus, string> = {
  pending: "Pending",
  opened: "Opened",
  completed: "Completed",
  cancelled: "Cancelled",
  expired: "Expired",
};

const STATUS_PILL_CLASSES: Record<AdminRecoveryStatus, string> = {
  pending: "status-pill status-pill--pending",
  opened: "status-pill status-pill--active",
  completed: "status-pill status-pill--success",
  cancelled: "status-pill status-pill--danger",
  expired: "status-pill",
};

// Only these two states can still be cancelled on the server.
function isCancellable(status: AdminRecoveryStatus): boolean {
  return status === "pending" || status === "opened";
}

function formatTime(epochMs: number): string {
  return new Date(epochMs).toLocaleString();
}

export default function AdminRecoveries() {
  const { tenantName, tenantSlug } = useSessionMe();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AdminRecoveryStatus | "">("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{
    key: string;
    data: AdminRecoveriesResult | null;
    error: string | null;
  } | null>(null);

  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const search = searchQuery.trim();
  const key = JSON.stringify([tenantSlug, page, pageSize, statusFilter, search, attempt]);
  const result = settled?.key === key ? settled : null;
  const recoveries = result?.data?.recoveries ?? [];
  const isFiltered = Boolean(search || statusFilter);

  useEffect(() => {
    const controller = new AbortController();
    const query = {
      page,
      pageSize,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(search ? { q: search } : {}),
    };

    const timer = window.setTimeout(() => {
      loadAdminRecoveries(tenantSlug, query, controller.signal).then(
        (data) => {
          if (!controller.signal.aborted) setSettled({ key, data, error: null });
        },
        (err: unknown) => {
          if (controller.signal.aborted) return;
          setSettled({
            key,
            data: null,
            error: err instanceof Error ? err.message : "Unable to load recoveries.",
          });
        },
      );
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, tenantSlug, page, pageSize, statusFilter, search]);

  const handleCancel = async (recovery: AdminRecoveryItem) => {
    setCancellingId(recovery.id);
    setNotice(null);
    try {
      await cancelAdminRecovery(tenantSlug, recovery.id);
      setNotice({
        kind: "success",
        text: `Recovery for ${recovery.fullName?.trim() || recovery.username} was cancelled. Its link no longer works.`,
      });
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not cancel this recovery. Please try again.",
      });
    } finally {
      setCancellingId(null);
      setConfirmingId(null);
      // Refresh either way so a 409 shows the status the server now holds.
      setAttempt((value) => value + 1);
    }
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Assisted Recovery</h1>
        <p>
          Recovery requests and the links issued by administrators in {tenantName}. Each link is single use and valid for 15 minutes.
        </p>
      </div>

      <RecoveryRequests onIssued={() => setAttempt((value) => value + 1)} />

      <h2 style={{ fontSize: "18px", fontWeight: 700, margin: 0 }}>
        Issued links
      </h2>

      {notice && (
        <div
          className={`alert alert--${notice.kind}`}
          role={notice.kind === "error" ? "alert" : "status"}
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div className="row" style={{ gap: "var(--space-2)", fontSize: "13px" }}>
            <FontAwesomeIcon icon={notice.kind === "error" ? ICONS.warning : ICONS.check} />
            <span>{notice.text}</span>
          </div>
          <button type="button" className="btn" style={{ minHeight: "30px" }} onClick={() => setNotice(null)}>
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
            aria-label="Search recoveries"
            placeholder="Search by user, email, or issuing admin"
            maxLength={256}
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <label className="filter-control">
          <select
            aria-label="Filter by recovery status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as AdminRecoveryStatus | "");
              setPage(1);
            }}
          >
            <option value="">Status: All</option>
            <option value="pending">Pending</option>
            <option value="opened">Opened</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="expired">Expired</option>
          </select>
        </label>
      </div>

      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Email</th>
              <th>Issued by</th>
              <th>Created</th>
              <th>Link expires</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {recoveries.map((recovery) => {
              const name = recovery.fullName?.trim() || recovery.username;
              const isCancelling = cancellingId === recovery.id;
              return (
                <tr key={recovery.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{name}</div>
                    {recovery.fullName && (
                      <div style={{ fontFamily: "var(--mono)", fontSize: "12px", color: "var(--fg-muted)" }}>
                        {recovery.username}
                      </div>
                    )}
                  </td>
                  <td style={{ fontSize: "13px", color: "var(--fg-muted)" }}>{recovery.email ?? "—"}</td>
                  <td style={{ fontSize: "13px" }}>{recovery.createdByName}</td>
                  <td style={{ fontFamily: "var(--mono)", fontSize: "13px", color: "var(--fg-muted)" }}>
                    {formatTime(recovery.createdAt)}
                  </td>
                  <td style={{ fontFamily: "var(--mono)", fontSize: "13px", color: "var(--fg-muted)" }}>
                    {formatTime(recovery.expiresAt)}
                  </td>
                  <td>
                    <span className={STATUS_PILL_CLASSES[recovery.status]}>{STATUS_LABELS[recovery.status]}</span>
                  </td>
                  <td>
                    {isCancellable(recovery.status) &&
                      (confirmingId === recovery.id ? (
                        <div className="row" style={{ gap: "var(--space-2)", flexWrap: "wrap" }}>
                          <span style={{ fontSize: "13px" }}>Cancel this recovery?</span>
                          <button
                            type="button"
                            className="btn btn--danger"
                            style={{ minHeight: "30px", fontSize: "13px" }}
                            disabled={isCancelling}
                            aria-busy={isCancelling}
                            onClick={() => void handleCancel(recovery)}
                          >
                            {isCancelling ? "Cancelling..." : "Yes, cancel"}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            style={{ minHeight: "30px", fontSize: "13px" }}
                            disabled={isCancelling}
                            onClick={() => setConfirmingId(null)}
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="admin-action-link"
                          aria-label={`Cancel recovery for ${name}`}
                          disabled={cancellingId !== null}
                          onClick={() => setConfirmingId(recovery.id)}
                        >
                          Cancel
                        </button>
                      ))}
                  </td>
                </tr>
              );
            })}

            {result === null && (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", color: "var(--fg-muted)", padding: "var(--space-6)" }}>
                  <span role="status">Loading recoveries…</span>
                </td>
              </tr>
            )}

            {result !== null && result.data === null && (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: "var(--space-6)" }}>
                  <span role="alert">
                    {result.error ?? "Could not load recoveries."}{" "}
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setAttempt((value) => value + 1)}
                    >
                      Retry
                    </button>
                  </span>
                </td>
              </tr>
            )}

            {result?.data && recoveries.length === 0 && (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", color: "var(--fg-muted)", padding: "var(--space-6)" }}>
                  {isFiltered
                    ? "No recoveries match your current search or filter criteria."
                    : "No assisted recoveries have been issued yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminPagination
        totalItems={result?.data?.total ?? 0}
        page={result?.data?.page ?? page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
    </div>
  );
}
