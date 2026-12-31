import { createContext, useContext, useMemo, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { loadAdminUsers } from "../../lib/adminUsers";
import type { AdminUsersQuery, AdminUsersResult } from "../../lib/adminUsers";
import { useSessionMe } from "../../context/sessionMe";
import { DataTable } from "../../components/DataTable";
import type { DataTableColumns, DataTableOptions } from "../../components/DataTable";
import CreateUserModal from "../../components/admin/CreateUserModal";
import ApproveEnrollmentDialog from "../../components/admin/ApproveEnrollmentDialog";
import BulkInviteDialog from "../../components/admin/BulkInviteDialog";
import type { BulkInviteResult } from "../../lib/adminUsers";
import AssistedRecoveryDialog from "../../components/admin/AssistedRecoveryDialog";
import UserActionDrawer from "../../components/admin/UserActionDrawer";
import { ICONS } from "../../lib/icons";
import { getEffectiveUserState, resolveSuspendTargets } from "../../lib/adminTypes";
import type {
  BulkSuspendPreview,
  ManagedUser,
  ManagedUserRole,
} from "../../lib/adminTypes";
import BulkSuspendDialog from "../../components/admin/BulkSuspendDialog";
import AccountChangeDialog from "../../components/admin/AccountChangeDialog";
import type { AccountChange } from "../../components/admin/AccountChangeDialog";

type UserFilters = Pick<AdminUsersQuery, "date" | "role" | "status">;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const UserRowActions = createContext<{
  selectedIds: Set<string>;
  toggle: (userId: string) => void;
  open: (userId: string) => void;
} | null>(null);

function UserCheckbox({ user }: { user: ManagedUser }) {
  const actions = useContext(UserRowActions);
  return (
    <input
      type="checkbox"
      aria-label={`Select ${user.name}`}
      checked={actions?.selectedIds.has(user.id) ?? false}
      onChange={() => actions?.toggle(user.id)}
    />
  );
}

function UserAction({ user }: { user: ManagedUser }) {
  const actions = useContext(UserRowActions);
  return (
    <button type="button" className="admin-action-link" onClick={() => actions?.open(user.id)}>
      Action
    </button>
  );
}

function renderStatusPill(user: ManagedUser) {
  const state = getEffectiveUserState(user);
  if (state === "ACTIVE") {
    return (
      <span className="status-pill status-pill--active">
        <span className="status-pill__dot" aria-hidden="true" />
        Active
      </span>
    );
  }
  if (state === "PENDING_ENROLLMENT") {
    return <span className="status-pill status-pill--pending">Pending enrollment</span>;
  }
  return <span className="status-pill status-pill--danger">Disabled</span>;
}

const userColumns: DataTableColumns = [
  { data: null, name: "selection", width: "44px" },
  { data: null, name: "name" },
  { data: "role", name: "role" },
  { data: "passkeyCount", name: "passkeys" },
  { data: "lastLogin", name: "lastLogin" },
  { data: null, name: "status" },
  { data: null, name: "action" },
];

const userSlots = {
  selection: (_: unknown, user: ManagedUser) => <UserCheckbox user={user} />,
  name: (_: unknown, user: ManagedUser) => (
    <div className="admin-user-cell">
      <div className="admin-user-avatar" aria-hidden="true">{getInitials(user.name)}</div>
      <div>
        <div style={{ fontWeight: 600 }}>{user.name}</div>
        <div style={{ fontSize: "12px", color: "var(--fg-muted)" }}>{user.email || "—"}</div>
      </div>
    </div>
  ),
  role: (role: ManagedUserRole) => <span>{role === "ADMIN" ? "Administrator" : "User"}</span>,
  passkeys: (count: number) => <span style={{ fontFamily: "var(--mono)" }}>{count}</span>,
  lastLogin: (lastLogin: string) => (
    <span style={{ fontFamily: "var(--mono)", fontSize: "13px", color: "var(--fg-muted)" }}>
      {lastLogin}
    </span>
  ),
  status: (_: unknown, user: ManagedUser) => renderStatusPill(user),
  action: (_: unknown, user: ManagedUser) => <UserAction user={user} />,
};

const userTableOptions: DataTableOptions = {
  autoWidth: true,
  ordering: false,
  serverSide: true,
  processing: true,
  pageLength: 10,
  lengthMenu: [5, 10, 20],
  searchDelay: 250,
  language: {
    search: "Search users",
    searchPlaceholder: "Name, email, or UID",
    emptyTable: "No users to display.",
    zeroRecords: "No users match your current search or filter criteria.",
    infoFiltered: "",
  },
};

const emptyUsers: ManagedUser[] = [];
const emptySuspendPreview: BulkSuspendPreview = {
  eligibleUsers: [],
  self: null,
  skippedNonActive: [],
};
const emptyInviteBatch: { users: ManagedUser[]; excludedCount: number } = {
  users: emptyUsers,
  excludedCount: 0,
};

function invitationNotice(sent: number, failed: number, skipped: number): { kind: "success" | "error"; text: string } {
  const skippedText =
    skipped === 0
      ? ""
      : skipped === 1
        ? " 1 user was skipped and can no longer be invited, for example because they finished enrollment."
        : ` ${skipped} users were skipped and can no longer be invited, for example because they finished enrollment.`;

  if (failed > 0) {
    const lead =
      sent === 0
        ? "No enrollment links were sent."
        : sent === 1
          ? "Enrollment link sent to 1 user."
          : `Enrollment links sent to ${sent} users.`;
    const failedText =
      failed === 1
        ? " Sending failed for 1 user, who is still selected. Their earlier link no longer works, so send again."
        : ` Sending failed for ${failed} users, who are still selected. Their earlier links no longer work, so send again.`;
    return { kind: "error", text: `${lead}${failedText}${skippedText}` };
  }
  if (sent === 0) {
    return { kind: "error", text: `Nobody could be invited.${skippedText}` };
  }
  const sentText =
    sent === 1
      ? "Enrollment link sent to 1 user. The link is valid for 24 hours."
      : `Enrollment links sent to ${sent} users. Each link is valid for 24 hours.`;
  return { kind: "success", text: `${sentText}${skippedText}` };
}

export default function AdminUsers() {
  const me = useSessionMe();
  const table = useRef<ComponentRef<typeof DataTable>>(null);
  const request = useRef<symbol | null>(null);
  const [filters, setFilters] = useState<UserFilters>({});
  const currentFilters = useRef<UserFilters>({});
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);

  const [selectedUsers, setSelectedUsers] = useState<ManagedUser[]>([]);
  const selectedIds = selectedUsers.map((u) => u.id);
  const [result, setResult] = useState<AdminUsersResult | null>(null);
  const [loadError, setLoadError] = useState(false);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [activeDrawerUserId, setActiveDrawerUserId] = useState<string | null>(
    null,
  );
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const [inviteTarget, setInviteTarget] = useState<ManagedUser | null>(null);
  const [recoveryTarget, setRecoveryTarget] = useState<ManagedUser | null>(null);
  const [accountChange, setAccountChange] = useState<{ user: ManagedUser; change: AccountChange } | null>(null);

  const [suspendDialog, setSuspendDialog] = useState<BulkSuspendPreview>(emptySuspendPreview);
  const [inviteBatch, setInviteBatch] = useState<{ users: ManagedUser[]; excludedCount: number }>(emptyInviteBatch);

  const fetchUsers: DataTableOptions["ajax"] = (input, drawPage, settings) => {
    const token = Symbol();
    request.current = token;
    const pageSize = input.length ?? 10;
    const page = Math.floor((input.start ?? 0) / pageSize) + 1;
    void loadAdminUsers(me.tenantSlug, me.tenantId, me.userId, {
      ...currentFilters.current,
      page,
      pageSize,
      q: input.search?.value.trim() || undefined,
    }).then(
      (data) => {
        const api = table.current?.dt();
        if (token !== request.current || !api || api.settings()[0] !== settings) return;
        if (data.page !== page) api.page(data.page - 1);
        setResult(data);
        setLoadError(false);
        drawPage({
          draw: input.draw,
          // The endpoint returns the matching total used for the info label and pager.
          recordsTotal: data.total,
          recordsFiltered: data.total,
          data: data.users,
        });
      },
      () => {
        if (token !== request.current || table.current?.dt()?.settings()[0] !== settings) return;
        setResult(null);
        setLoadError(true);
        drawPage({ draw: input.draw, recordsTotal: 0, recordsFiltered: 0, data: [] });
      },
    );
  };
  const users = result?.users ?? emptyUsers;
  const paginatedUsers = users;
  const activeDrawerUser = users.find((u) => u.id === activeDrawerUserId) ?? null;

  const eligiblePendingSelected = useMemo(
    () =>
      selectedUsers.filter(
        (u) => u.status === "PENDING_ENROLLMENT" && !u.disabled && u.email,
      ),
    [selectedUsers],
  );

  const suspendPreview = resolveSuspendTargets(selectedUsers, me.userId);

  const allOnPageSelected =
    paginatedUsers.length > 0 &&
    paginatedUsers.every((u) => selectedIds.includes(u.id));

  const toggleSelectAllOnPage = () => {
    const pageIds = new Set(paginatedUsers.map((u) => u.id));
    setSelectedUsers((prev) => allOnPageSelected
      ? prev.filter((u) => !pageIds.has(u.id))
      : [...prev.filter((u) => !pageIds.has(u.id)), ...paginatedUsers]);
  };

  const toggleSelectRow = (userId: string) => {
    const user = users.find((u) => u.id === userId);
    if (!user) return;
    setSelectedUsers((prev) => prev.some((u) => u.id === userId)
      ? prev.filter((u) => u.id !== userId) : [...prev, user]);
  };

  const updateFilters = (next: UserFilters) => {
    currentFilters.current = next;
    setFilters(next);
    table.current?.dt()?.ajax.reload();
  };

  const handleResetFilters = () => {
    table.current?.dt()?.search("");
    updateFilters({});
  };

  const handleUserCreated = (name: string) => {
    setIsCreateOpen(false);
    setNotice({
      kind: "success",
      text: `${name} was created. To let them set up their account, open Action and issue an enrollment link.`,
    });
    table.current?.dt()?.ajax.reload();
  };

  const handleInvitationSent = (user: ManagedUser) => {
    setInviteTarget(null);
    setActiveDrawerUserId(null);
    setSelectedUsers([]);
    setNotice({ kind: "success", text: `Enrollment link sent to ${user.email}. It is valid for 24 hours.` });
  };

  const handleBulkInvited = (recipients: ManagedUser[], result: BulkInviteResult) => {
    setInviteBatch(emptyInviteBatch);
    setActiveDrawerUserId(null);
    // Keep the users whose send failed selected so they can be sent again.
    setSelectedUsers(recipients.filter((u) => result.failed.includes(u.id)));
    setNotice(invitationNotice(result.sent.length, result.failed.length, result.skipped.length));
    table.current?.dt()?.ajax.reload();
  };

  const handleRecoveryStarted = (user: ManagedUser) => {
    setRecoveryTarget(null);
    setActiveDrawerUserId(null);
    setSelectedUsers([]);
    setNotice({ kind: "success", text: `Assisted recovery link sent to ${user.email}. It is valid for 15 minutes and works once.` });
  };

  const handleSuspended = (users: ManagedUser[]) => {
    setSuspendDialog(emptySuspendPreview);
    setActiveDrawerUserId(null);
    setSelectedUsers([]);
    setNotice({
      kind: "success",
      text: users.length > 1
        ? `${users.length} users were disabled. Their sessions have ended.`
        : users[0].status === "PENDING_ENROLLMENT"
          ? `${users[0].name} was disabled. Any invitation link they had no longer works.`
          : `${users[0].name} was disabled. Their sessions have ended.`,
    });
    table.current?.dt()?.ajax.reload();
  };

  const handleAccountChanged = (user: ManagedUser, change: AccountChange) => {
    const messages: Record<AccountChange, string> = {
      reactivate: user.status === "PENDING_ENROLLMENT"
        ? `${user.name}'s account was enabled. Open Action to issue a new enrollment link.`
        : `${user.name}'s account was enabled.`,
      make_admin: `${user.name} is now an Administrator.`,
      remove_admin: `${user.name} is no longer an Administrator.`,
    };
    setAccountChange(null);
    setActiveDrawerUserId(null);
    setSelectedUsers([]);
    setNotice({ kind: "success", text: messages[change] });
    table.current?.dt()?.ajax.reload();
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>User Management</h1>
        <p>
          Manage members, roles, and first-time enrollment approvals in{" "}
          {me.tenantName}.
        </p>
      </div>

      {notice && (
        <div
          className={`alert alert--${notice.kind}`}
          role={notice.kind === "error" ? "alert" : "status"}
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div
            className="row"
            style={{ gap: "var(--space-2)", fontSize: "13px" }}
          >
            <FontAwesomeIcon icon={notice.kind === "error" ? ICONS.warning : ICONS.check} />
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            className="btn"
            style={{ minHeight: "30px" }}
            onClick={() => setNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="admin-toolbar">
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => setIsCreateOpen(true)}
        >
          <FontAwesomeIcon icon={ICONS.add} />
          <span>Add User</span>
        </button>

        <label className="filter-control">
          <input
            type="date"
            aria-label="Filter by created date"
            value={filters.date ?? ""}
            onChange={(e) => updateFilters({ ...filters, date: e.target.value || undefined })}
          />
        </label>

        <label className="filter-control">
          <select
            aria-label="Filter by user status"
            value={filters.status ?? ""}
            onChange={(e) => updateFilters({ ...filters, status: (e.target.value || undefined) as UserFilters["status"] })}
          >
            <option value="">Status: All</option>
            <option value="active">Active</option>
            <option value="pending_enrollment">Pending enrollment</option>
            <option value="disabled">Disabled</option>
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
          <div className="row" style={{ gap: "var(--space-3)" }}>
            <span style={{ fontSize: "13px", fontWeight: 600 }}>Role:</span>
            <label className="filter-control">
              <select
                aria-label="Filter by role"
                value={filters.role ?? ""}
                onChange={(e) => updateFilters({ ...filters, role: (e.target.value || undefined) as UserFilters["role"] })}
              >
                <option value="">All roles</option>
                <option value="admin">Administrator</option>
                <option value="user">User</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            className="link-btn"
            style={{ fontSize: "13px" }}
            onClick={handleResetFilters}
          >
            Reset all filters
          </button>
        </div>
      )}

      {selectedIds.length > 0 && (
        <div
          className="admin-bulk-bar"
          role="region"
          aria-label="Bulk user actions"
        >
          <div className="admin-bulk-bar__info">
            <span>
              Selected <b>{selectedIds.length}</b> user(s)
            </span>
            <span style={{ color: "var(--fg-muted)" }}>&bull;</span>
            <span>
              <b>{eligiblePendingSelected.length}</b> pending
            </span>
            <span style={{ color: "var(--fg-muted)" }}>&bull;</span>
            <span>
              <b>{suspendPreview.eligibleUsers.length}</b> can be disabled
            </span>
          </div>

          <div className="admin-bulk-bar__actions">
            <button
              type="button"
              className="btn btn--primary"
              style={{ minHeight: "34px", fontSize: "13px" }}
              disabled={eligiblePendingSelected.length === 0}
              title={
                eligiblePendingSelected.length === 0
                  ? "Only users in Pending enrollment status can receive an enrollment link."
                  : eligiblePendingSelected.length === 1
                    ? "Approve and send an enrollment link to the selected pending user"
                    : "Approve and send enrollment links to the selected pending users"
              }
              onClick={() => {
                if (eligiblePendingSelected.length === 1) {
                  setInviteTarget(eligiblePendingSelected[0]);
                } else {
                  setInviteBatch({
                    users: eligiblePendingSelected,
                    excludedCount: selectedUsers.length - eligiblePendingSelected.length,
                  });
                }
              }}
            >
              <FontAwesomeIcon icon={ICONS.contact} />
              <span>Approve &amp; Send ({eligiblePendingSelected.length})</span>
            </button>

            <button
              type="button"
              className="btn btn--danger"
              style={{ minHeight: "34px", fontSize: "13px" }}
              disabled={suspendPreview.eligibleUsers.length === 0}
              title={
                suspendPreview.eligibleUsers.length === 0
                  ? suspendPreview.self
                    ? "You cannot change your own account. Ask another administrator."
                    : "Only Active users can be disabled in bulk."
                  : "Disable selected active users"
              }
              onClick={() => setSuspendDialog(suspendPreview)}
            >
              <FontAwesomeIcon icon={ICONS.ban} />
              <span>Disable ({suspendPreview.eligibleUsers.length})</span>
            </button>

            <button
              type="button"
              className="btn"
              style={{ minHeight: "34px", fontSize: "13px" }}
              onClick={() => setSelectedUsers([])}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {loadError && <div className="alert alert--error" role="alert">Users could not be loaded.</div>}

      <div className="admin-table-scroll">
        <UserRowActions.Provider value={{
          selectedIds: new Set(selectedIds),
          toggle: toggleSelectRow,
          open: setActiveDrawerUserId,
        }}>
          <DataTable
            ref={table}
            className="admin-table"
            ajax={fetchUsers}
            columns={userColumns}
            slots={userSlots}
            options={userTableOptions}
          >
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Select all users on this page"
                    checked={allOnPageSelected}
                    onChange={toggleSelectAllOnPage}
                  />
                </th>
                <th>Name</th>
                <th>Role</th>
                <th>Passkeys</th>
                <th>Last login</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
          </DataTable>
        </UserRowActions.Provider>
      </div>

      {/* Modals & Drawer */}
      <CreateUserModal
        isOpen={isCreateOpen}
        tenantSlug={me.tenantSlug}
        tenantName={me.tenantName}
        onClose={() => setIsCreateOpen(false)}
        onCreated={handleUserCreated}
      />

      <UserActionDrawer
        user={activeDrawerUser}
        isSelf={activeDrawerUser?.id === me.userId}
        onClose={() => setActiveDrawerUserId(null)}
        onRequestApproveEnrollment={setInviteTarget}
        onRequestAssistedRecovery={setRecoveryTarget}
        onToggleRole={(user) =>
          setAccountChange({ user, change: user.role === "ADMIN" ? "remove_admin" : "make_admin" })
        }
        onToggleSuspend={(user) =>
          user.disabled
            ? setAccountChange({ user, change: "reactivate" })
            // Passed directly so a pending user is included. The drawer never offers the signed-in admin.
            : setSuspendDialog({ eligibleUsers: [user], self: null, skippedNonActive: [] })
        }
      />

      <ApproveEnrollmentDialog
        tenantSlug={me.tenantSlug}
        user={inviteTarget}
        onCancel={() => setInviteTarget(null)}
        onSent={handleInvitationSent}
      />

      <BulkInviteDialog
        tenantSlug={me.tenantSlug}
        users={inviteBatch.users}
        excludedCount={inviteBatch.excludedCount}
        onCancel={() => setInviteBatch(emptyInviteBatch)}
        onSent={handleBulkInvited}
      />

      <AssistedRecoveryDialog
        tenantSlug={me.tenantSlug}
        user={recoveryTarget}
        onCancel={() => setRecoveryTarget(null)}
        onStarted={handleRecoveryStarted}
      />

      <BulkSuspendDialog
        tenantSlug={me.tenantSlug}
        users={suspendDialog.eligibleUsers}
        self={suspendDialog.self}
        skippedNonActiveCount={suspendDialog.skippedNonActive.length}
        onCancel={() => setSuspendDialog(emptySuspendPreview)}
        onSuspended={handleSuspended}
      />

      <AccountChangeDialog
        tenantSlug={me.tenantSlug}
        user={accountChange?.user ?? null}
        change={accountChange?.change ?? null}
        onCancel={() => setAccountChange(null)}
        onChanged={handleAccountChanged}
      />
    </div>
  );
}
