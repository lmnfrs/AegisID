import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { ManagedUser } from "../../lib/adminTypes";
import { ICONS } from "../../lib/icons";

interface UserActionDrawerProps {
  user: ManagedUser | null;
  isLastActiveAdmin: boolean;
  // True when the drawer's user is the signed-in administrator.
  isSelf: boolean;
  onClose: () => void;
  onRequestApproveEnrollment: (user: ManagedUser) => void;
  onRequestAssistedRecovery: (user: ManagedUser) => void;
  onToggleRole: (userId: string) => void;
  onToggleSuspend: (userId: string) => void;
}

export default function UserActionDrawer({
  user,
  isLastActiveAdmin,
  isSelf,
  onClose,
  onRequestApproveEnrollment,
  onRequestAssistedRecovery,
  onToggleRole,
  onToggleSuspend,
}: UserActionDrawerProps) {
  if (!user) return null;

  const isPending = user.status === "PENDING_ENROLLMENT";
  const isDisabled = user.disabled;
  const recoveryBlockedReason = isDisabled
    ? "A disabled user cannot be recovered."
    : !user.email
      ? "This user has no email address."
      : isSelf
        ? "You cannot start an assisted recovery for your own account."
        : undefined;

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer">
        <div className="drawer__header">
          <div>
            <h2
              id="user-drawer-title"
              style={{ fontSize: "18px", fontWeight: 700 }}
            >
              {user.name}
            </h2>
            <div
              style={{
                fontSize: "13px",
                color: "var(--fg-muted)",
                marginTop: "2px",
              }}
            >
              {user.email}
            </div>
          </div>
          <button
            type="button"
            className="inline-icon-btn"
            aria-label="Close drawer"
            onClick={onClose}
          >
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="drawer__section">
          <div
            className="portal-card__eyebrow"
            style={{ marginBottom: "var(--space-2)" }}
          >
            Account Overview
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">User ID</span>
            <code
              className="drawer__kv-value"
              style={{ fontFamily: "var(--mono)" }}
            >
              {user.id}
            </code>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Role</span>
            <span className="drawer__kv-value">
              {user.role === "ADMIN" ? "Administrator" : "User"}
            </span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Lifecycle Status</span>
            <span className="drawer__kv-value">
              {user.status === "ACTIVE" ? "Active" : "Pending enrollment"}
            </span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Account Access</span>
            <span
              className="drawer__kv-value"
              style={{ color: isDisabled ? "var(--danger)" : "var(--success)" }}
            >
              {isDisabled ? "Disabled" : "Enabled"}
            </span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Created Date</span>
            <span className="drawer__kv-value">{user.createdAt}</span>
          </div>
        </div>

        <div className="drawer__section">
          <div
            className="portal-card__eyebrow"
            style={{ marginBottom: "var(--space-2)" }}
          >
            Authentication Summary
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Registered Passkeys</span>
            <span className="drawer__kv-value">
              {user.passkeyCount} device(s)
            </span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">TOTP Backup</span>
            <span className="drawer__kv-value">
              {user.totpEnabled ? "Configured" : "Not configured"}
            </span>
          </div>
          <div className="drawer__kv">
            <span className="drawer__kv-label">Last Login</span>
            <span className="drawer__kv-value">{user.lastLogin}</span>
          </div>
          <p
            style={{
              margin: "10px 0 0",
              fontSize: "12px",
              color: "var(--fg-muted)",
            }}
          >
            For security compliance, raw WebAuthn public keys and TOTP secrets
            are never exposed in the Admin Console.
          </p>
        </div>

        <div className="stack" style={{ gap: "var(--space-3)" }}>
          <div className="portal-card__eyebrow" style={{ marginBottom: 0 }}>
            Administrative Actions
          </div>

          {isPending && (
            <button
              type="button"
              className="btn btn--primary btn--block"
              disabled={isDisabled || !user.email}
              title={
                isDisabled
                  ? "A disabled user cannot be invited."
                  : user.email
                    ? undefined
                    : "This user has no email address."
              }
              onClick={() => onRequestApproveEnrollment(user)}
            >
              <FontAwesomeIcon icon={ICONS.contact} />
              <span>Approve &amp; Issue Enrollment Link</span>
            </button>
          )}

          {!isPending && (
            <button
              type="button"
              className="btn btn--block"
              disabled={recoveryBlockedReason !== undefined}
              title={recoveryBlockedReason}
              onClick={() => onRequestAssistedRecovery(user)}
            >
              <FontAwesomeIcon icon={ICONS.lock} />
              <span>Start Assisted Recovery</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn--block"
            disabled={isLastActiveAdmin && user.role === "ADMIN"}
            title={
              isLastActiveAdmin && user.role === "ADMIN"
                ? "Cannot demote the last active Administrator in this tenant."
                : undefined
            }
            onClick={() => onToggleRole(user.id)}
          >
            <FontAwesomeIcon icon={ICONS.adminShield} />
            <span>
              {user.role === "ADMIN"
                ? "Change Role to Standard User"
                : "Promote to Tenant Administrator"}
            </span>
          </button>

          {!isPending && (
            <button
              type="button"
              className={
                isDisabled
                  ? "btn btn--primary btn--block"
                  : "btn btn--danger btn--block"
              }
              disabled={isLastActiveAdmin && !isDisabled}
              title={
                isLastActiveAdmin && !isDisabled
                  ? "Cannot disable the last active Administrator in this tenant."
                  : undefined
              }
              onClick={() => onToggleSuspend(user.id)}
            >
              <FontAwesomeIcon icon={isDisabled ? ICONS.check : ICONS.ban} />
              <span>{isDisabled ? "Enable Account" : "Disable Account"}</span>
            </button>
          )}

          {isLastActiveAdmin && (
            <div className="alert alert--info" style={{ fontSize: "12px" }}>
              Protected: This account is the last active Administrator in the
              tenant. Assign another Administrator before changing role or
              suspending.
            </div>
          )}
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
