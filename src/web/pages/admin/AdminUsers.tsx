import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { loadAdminUsers } from "../../lib/adminUsers";
import type { AdminUsersQuery, AdminUsersResult } from "../../lib/adminUsers";
import { useSessionMe } from "../../context/sessionMe";
import { DataTable } from "../../components/DataTable";
import type { DataTableColumns, DataTableOptions } from "../../components/DataTable";
import AdminPagination from "../../components/admin/AdminPagination";
import CreateUserModal from "../../components/admin/CreateUserModal";
import ApproveEnrollmentDialog from "../../components/admin/ApproveEnrollmentDialog";
import UserActionDrawer from "../../components/admin/UserActionDrawer";
import { ICONS } from "../../lib/icons";
import { getEffectiveUserState, resolveSuspendTargets } from "../../context/mock/AdminContext";
import type {
  BulkSuspendPreview,
  EffectiveUserState,
  ManagedUser,
  ManagedUserRole,
} from "../../context/mock/AdminContext";
import BulkSuspendDialog from "../../components/admin/BulkSuspendDialog";

type StatusFilter = "ALL" | EffectiveUserState;
type RoleFilter = "ALL" | ManagedUserRole;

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

// The API already filters and pages the rows. Keep DataTables controls off for this table.
const userTableOptions: DataTableOptions = {
  autoWidth: false,
  ordering: false,
  paging: false,
  searching: false,
  info: false,
  layout: { topStart: null, topEnd: null, bottomStart: null, bottomEnd: null },
};

const emptyUsers: ManagedUser[] = [];

export default function AdminUsers() {
  const me = useSessionMe();
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL");
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [selectedUsers, setSelectedUsers] = useState<ManagedUser[]>([]);
  const selectedIds = selectedUsers.map((u) => u.id);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [result, setResult] = useState<{ key: string; data: AdminUsersResult | null } | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [activeDrawerUserId, setActiveDrawerUserId] = useState<string | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);

  const [approveDialog, setApproveDialog] = useState<{
    users: ManagedUser[];
    skippedCount: number;
  }>({ users: [], skippedCount: 0 });

  const [suspendDialog, setSuspendDialog] = useState<BulkSuspendPreview>({
    eligibleUsers: [],
    protectedAdmins: [],
    skippedNonActive: [],
  });

  useEffect(() => {
    const search = searchQuery.trim();
    if (search === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, debouncedSearch]);

  const query = useMemo<AdminUsersQuery>(() => ({
    page,
    pageSize,
    q: debouncedSearch || undefined,
    date: dateFilter || undefined,
    role: roleFilter === "ALL" ? undefined : roleFilter.toLowerCase() as Lowercase<ManagedUserRole>,
    status: statusFilter === "ALL" ? undefined : statusFilter.toLowerCase() as Lowercase<EffectiveUserState>,
  }), [page, pageSize, debouncedSearch, dateFilter, roleFilter, statusFilter]);
  const key = JSON.stringify([me.tenantSlug, me.tenantId, me.userId, me.role, query]);
  useEffect(() => {
    let active = true;
    void loadAdminUsers(me.tenantSlug, me.tenantId, me.userId, query).then(
      (data) => { if (active) setResult({ key, data }); },
      () => { if (active) setResult({ key, data: null }); },
    );
    return () => { active = false; };
  }, [key, me.tenantSlug, me.tenantId, me.userId, query]);
  const current = result?.key === key ? result : null;
  const users = current?.data?.users ?? emptyUsers;
  const loading = !current;
  const error = current !== null && current.data === null;
  const activeAdminCount = result?.data?.activeAdminCount ?? 0;
  const paginatedUsers = users;
  const activeDrawerUser = users.find((u) => u.id === activeDrawerUserId) ?? null;

  const eligiblePendingSelected = useMemo(
    () =>
      selectedUsers.filter(
        (u) => u.status === "PENDING_ENROLLMENT" && !u.disabled,
      ),
    [selectedUsers],
  );

  const suspendPreview = resolveSuspendTargets(selectedUsers, selectedIds, activeAdminCount);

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

  const handleResetFilters = () => {
    setSearchQuery("");
    setDebouncedSearch("");
    setDateFilter("");
    setStatusFilter("ALL");
    setRoleFilter("ALL");
    setPage(1);
  };

  const actionUnavailable = () => setNotice("User management actions are not available yet.");

  const handleCreateUser = () => {
    setIsCreateOpen(false);
    actionUnavailable();
  };

  const handleConfirmApprove = () => {
    setApproveDialog({ users: [], skippedCount: 0 });
    actionUnavailable();
  };

  const handleConfirmBulkSuspend = () => {
    setSuspendDialog({ eligibleUsers: [], protectedAdmins: [], skippedNonActive: [] });
    actionUnavailable();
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
          className="alert alert--error"
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div
            className="row"
            style={{ gap: "var(--space-2)", fontSize: "13px" }}
          >
            <FontAwesomeIcon icon={ICONS.warning} />
            <span>{notice}</span>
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

        <div className="admin-search">
          <FontAwesomeIcon icon={ICONS.search} className="admin-search__icon" />
          <input
            type="text"
            className="input"
            aria-label="Search users"
            placeholder="Search by name, email, or UID"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <label className="filter-control">
          <input
            type="date"
            aria-label="Filter by created date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
          />
        </label>

        <label className="filter-control">
          <select
            aria-label="Filter by user status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as StatusFilter);
              setPage(1);
            }}
          >
            <option value="ALL">Status: All</option>
            <option value="ACTIVE">Active</option>
            <option value="PENDING_ENROLLMENT">Pending enrollment</option>
            <option value="DISABLED">Disabled</option>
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
                value={roleFilter}
                onChange={(e) => {
                  setRoleFilter(e.target.value as RoleFilter);
                  setPage(1);
                }}
              >
                <option value="ALL">All roles</option>
                <option value="ADMIN">Administrator</option>
                <option value="USER">User</option>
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
              <b>{suspendPreview.eligibleUsers.length}</b> suspendable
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
                  : "Approve and send enrollment links to selected pending users"
              }
              onClick={() =>
                setApproveDialog({
                  users: eligiblePendingSelected,
                  skippedCount:
                    selectedUsers.length - eligiblePendingSelected.length,
                })
              }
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
                  ? suspendPreview.protectedAdmins.length > 0
                    ? "Cannot suspend the last active Administrator in this tenant."
                    : "Only Active users can be suspended."
                  : "Suspend selected active users"
              }
              onClick={() => setSuspendDialog(suspendPreview)}
            >
              <FontAwesomeIcon icon={ICONS.ban} />
              <span>Suspend ({suspendPreview.eligibleUsers.length})</span>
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

      <div className="admin-table-wrap">
        <UserRowActions.Provider value={{
          selectedIds: new Set(selectedIds),
          toggle: toggleSelectRow,
          open: setActiveDrawerUserId,
        }}>
          <DataTable
            key={loading ? "loading" : error ? "error" : key}
            className="admin-table"
            data={users}
            columns={userColumns}
            slots={userSlots}
            options={{
              ...userTableOptions,
              language: {
                emptyTable: loading ? "Loading users..." : error ? "Users could not be loaded."
                  : "No users match your current search or filter criteria.",
              },
            }}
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
                <th>Number of Passkey</th>
                <th>Last login</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
          </DataTable>
        </UserRowActions.Provider>
      </div>

      <AdminPagination
        totalItems={result?.data?.total ?? 0}
        windowPages
        page={current?.data?.page ?? page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

      {/* Modals & Drawer */}
      <CreateUserModal
        isOpen={isCreateOpen}
        tenantName={me.tenantName}
        existingEmails={users.map((u) => u.email)}
        onClose={() => setIsCreateOpen(false)}
        onCreate={handleCreateUser}
      />

      <UserActionDrawer
        user={activeDrawerUser}
        isLastActiveAdmin={
          Boolean(activeDrawerUser) &&
          activeDrawerUser?.role === "ADMIN" &&
          activeDrawerUser?.status === "ACTIVE" &&
          !activeDrawerUser?.disabled &&
          activeAdminCount <= 1
        }
        onClose={() => setActiveDrawerUserId(null)}
        onRequestApproveEnrollment={(target) =>
          setApproveDialog({ users: [target], skippedCount: 0 })
        }
        onToggleRole={actionUnavailable}
        onToggleSuspend={actionUnavailable}
      />

      <ApproveEnrollmentDialog
        users={approveDialog.users}
        skippedCount={approveDialog.skippedCount}
        onCancel={() => setApproveDialog({ users: [], skippedCount: 0 })}
        onConfirm={handleConfirmApprove}
      />

      <BulkSuspendDialog
        users={suspendDialog.eligibleUsers}
        protectedAdmins={suspendDialog.protectedAdmins}
        skippedNonActiveCount={suspendDialog.skippedNonActive.length}
        onCancel={() =>
          setSuspendDialog({
            eligibleUsers: [],
            protectedAdmins: [],
            skippedNonActive: [],
          })
        }
        onConfirm={handleConfirmBulkSuspend}
      />
    </div>
  );
}
