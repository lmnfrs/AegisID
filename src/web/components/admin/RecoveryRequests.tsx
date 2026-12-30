import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useSessionMe } from "../../context/sessionMe";
import AdminPagination from "./AdminPagination";
import AssistedRecoveryDialog from "./AssistedRecoveryDialog";
import { dismissRecoveryRequest, loadRecoveryRequests } from "../../lib/adminRecoveries";
import type { AdminRecoveryRequestItem, AdminRecoveryRequestsResult } from "../../lib/adminRecoveries";
import type { ManagedUser } from "../../lib/adminTypes";
import { ICONS } from "../../lib/icons";

type RecoveryTarget = Pick<ManagedUser, "id" | "name" | "email">;

function formatTime(epochMs: number): string {
  return new Date(epochMs).toLocaleString();
}

interface RecoveryRequestsProps {
  onIssued: () => void;
}

export default function RecoveryRequests({ onIssued }: RecoveryRequestsProps) {
  const { tenantSlug, userId } = useSessionMe();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{
    key: string;
    data: AdminRecoveryRequestsResult | null;
    error: string | null;
  } | null>(null);

  const [target, setTarget] = useState<RecoveryTarget | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const key = JSON.stringify([tenantSlug, page, pageSize, attempt]);
  const result = settled?.key === key ? settled : null;
  const requests = result?.data?.requests ?? [];

  useEffect(() => {
    const controller = new AbortController();

    const timer = window.setTimeout(() => {
      loadRecoveryRequests(tenantSlug, { page, pageSize }, controller.signal).then(
        (data) => {
          if (!controller.signal.aborted) setSettled({ key, data, error: null });
        },
        (err: unknown) => {
          if (controller.signal.aborted) return;
          setSettled({
            key,
            data: null,
            error: err instanceof Error ? err.message : "Unable to load requests.",
          });
        },
      );
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, tenantSlug, page, pageSize]);

  const handleStarted = (user: RecoveryTarget) => {
    setTarget(null);
    setNotice({
      kind: "success",
      text: `Assisted recovery link sent to ${user.email}. It is valid for 15 minutes and works once.`,
    });
    setAttempt((value) => value + 1);
    onIssued();
  };

  const handleCancelled = () => {
    setTarget(null);
    setAttempt((value) => value + 1);
  };

  const handleDismiss = async (request: AdminRecoveryRequestItem) => {
    const name = request.fullName?.trim() || request.username;
    setDismissingId(request.id);
    setNotice(null);
    try {
      await dismissRecoveryRequest(tenantSlug, request.id);
      setNotice({ kind: "success", text: `Recovery request from ${name} was dismissed.` });
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not dismiss this request. Please try again.",
      });
    } finally {
      setDismissingId(null);
      setConfirmingId(null);
      // Refresh either way so the list matches what the server now holds.
      setAttempt((value) => value + 1);
    }
  };

  return (
    <div className="stack">
      <div className="stack" style={{ gap: "var(--space-2)" }}>
        <h2 style={{ fontSize: "18px", fontWeight: 700, margin: 0 }}>
          Open requests
        </h2>
        <div className="alert alert--warning" style={{ fontSize: "13px" }}>
          A request does not prove identity. Anyone who knows the email address can send one. Check the person&apos;s
          identity before you send a link.
        </div>
      </div>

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

      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Email</th>
              <th>Requested</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {requests.map((request) => {
              const name = request.fullName?.trim() || request.username;
              const isOwnRequest = request.userId === userId;
              const reasonId = `recovery-request-self-${request.id}`;
              const isDismissing = dismissingId === request.id;
              return (
                <tr key={request.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{name}</div>
                    {request.fullName && (
                      <div style={{ fontFamily: "var(--mono)", fontSize: "12px", color: "var(--fg-muted)" }}>
                        {request.username}
                      </div>
                    )}
                  </td>
                  <td style={{ fontSize: "13px", color: "var(--fg-muted)" }}>{request.email ?? "—"}</td>
                  <td style={{ fontFamily: "var(--mono)", fontSize: "13px", color: "var(--fg-muted)" }}>
                    {formatTime(request.createdAt)}
                  </td>
                  <td>
                    {confirmingId === request.id ? (
                      <div className="row" style={{ gap: "var(--space-2)", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "13px" }}>Dismiss this request?</span>
                        <button
                          type="button"
                          className="btn btn--danger"
                          style={{ minHeight: "30px", fontSize: "13px" }}
                          disabled={isDismissing}
                          aria-busy={isDismissing}
                          onClick={() => void handleDismiss(request)}
                        >
                          {isDismissing ? "Dismissing..." : "Yes, dismiss"}
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ minHeight: "30px", fontSize: "13px" }}
                          disabled={isDismissing}
                          onClick={() => setConfirmingId(null)}
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <div className="row" style={{ gap: "var(--space-3)", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="admin-action-link"
                          aria-label={`Review request for ${name}`}
                          aria-describedby={isOwnRequest ? reasonId : undefined}
                          disabled={isOwnRequest || dismissingId !== null}
                          onClick={() => setTarget({ id: request.userId, name, email: request.email ?? "" })}
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          className="admin-action-link"
                          aria-label={`Dismiss request for ${name}`}
                          disabled={dismissingId !== null}
                          onClick={() => setConfirmingId(request.id)}
                        >
                          Dismiss
                        </button>
                        {isOwnRequest && (
                          <span id={reasonId} style={{ fontSize: "12px", color: "var(--fg-muted)" }}>
                            Another administrator must act on your own request.
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}

            {result === null && (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", color: "var(--fg-muted)", padding: "var(--space-6)" }}>
                  <span role="status">Loading requests…</span>
                </td>
              </tr>
            )}

            {result !== null && result.data === null && (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", padding: "var(--space-6)" }}>
                  <span role="alert">
                    {result.error ?? "Could not load requests."}{" "}
                    <button type="button" className="link-btn" onClick={() => setAttempt((value) => value + 1)}>
                      Retry
                    </button>
                  </span>
                </td>
              </tr>
            )}

            {result?.data && requests.length === 0 && (
              <tr>
                <td colSpan={4} style={{ textAlign: "center", color: "var(--fg-muted)", padding: "var(--space-6)" }}>
                  No open requests.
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

      <AssistedRecoveryDialog
        tenantSlug={tenantSlug}
        user={target}
        onCancel={handleCancelled}
        onStarted={handleStarted}
      />
    </div>
  );
}
