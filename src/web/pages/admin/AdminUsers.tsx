import { useEffect, useMemo, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { usePortal } from '../../context/PortalContext';
import type { BulkSuspendPreview, ManagedUser, ManagedUserRole, ManagedUserStatus } from '../../context/AdminContext';
import AdminPagination from '../../components/admin/AdminPagination';
import CreateUserModal from '../../components/admin/CreateUserModal';
import ApproveEnrollmentDialog from '../../components/admin/ApproveEnrollmentDialog';
import UserActionDrawer from '../../components/admin/UserActionDrawer';
import { ICONS } from '../../lib/icons';
import { resolveSuspendTargets, useAdmin } from '../../context/AdminContext';
import BulkSuspendDialog from '../../components/admin/BulkSuspendDialog';

type StatusFilter = 'ALL' | ManagedUserStatus;
type RoleFilter = 'ALL' | ManagedUserRole;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function AdminUsers() {
    const { currentTenant } = usePortal();
    const { users, addUser, approveEnrollmentsBulk, toggleUserRole, toggleUserSuspend, suspendUsersBulk } = useAdmin();

    const [searchQuery, setSearchQuery] = useState('');
    const [dateFilter, setDateFilter] = useState('');
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
    const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
    const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const [selectedIds, setSelectedIds] = useState<string[]>([]);

    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [activeDrawerUserId, setActiveDrawerUserId] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const [approveDialog, setApproveDialog] = useState<{
        users: ManagedUser[];
        skippedCount: number;
        }>({ users: [], skippedCount: 0 });

        useEffect(() => {
        setSelectedIds([]);
        setActiveDrawerUserId(null);
        setApproveDialog({ users: [], skippedCount: 0 });
        setPage(1);
    }, [currentTenant.id]);

    const [suspendDialog, setSuspendDialog] = useState<BulkSuspendPreview>({
        eligibleUsers: [],
        protectedAdmins: [],
        skippedNonActive: [],
    });

    useEffect(() => {
        setSelectedIds([]);
        setActiveDrawerUserId(null);
        setApproveDialog({ users: [], skippedCount: 0 });
        setSuspendDialog({ eligibleUsers: [], protectedAdmins: [], skippedNonActive: [] });
        setPage(1);
    }, [currentTenant.id]);

    const activeAdminCount = useMemo(
        () => users.filter((u) => u.role === 'ADMIN' && u.status === 'ACTIVE').length,
        [users]
    );

    const filteredUsers = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return users.filter((u) => {
        if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q) && !u.id.toLowerCase().includes(q)) {
            return false;
        }
        if (dateFilter && u.createdAt !== dateFilter) return false;
        if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
        if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
        return true;
        });
    }, [users, searchQuery, dateFilter, statusFilter, roleFilter]);

    const paginatedUsers = useMemo(() => {
        const start = (page - 1) * pageSize;
        return filteredUsers.slice(start, start + pageSize);
    }, [filteredUsers, page, pageSize]);

    const activeDrawerUser = useMemo(
        () => users.find((u) => u.id === activeDrawerUserId) ?? null,
        [users, activeDrawerUserId]
    );

    const selectedUsers = useMemo(() => {
        const idSet = new Set(selectedIds);
        return users.filter((u) => idSet.has(u.id));
    }, [users, selectedIds]);

    const eligiblePendingSelected = useMemo(
        () => selectedUsers.filter((u) => u.status === 'PENDING_ENROLLMENT'),
        [selectedUsers]
    );

    const suspendPreview = useMemo(
        () => resolveSuspendTargets(users, selectedIds),
        [users, selectedIds]
    );

    const allOnPageSelected =
        paginatedUsers.length > 0 && paginatedUsers.every((u) => selectedIds.includes(u.id));

    const toggleSelectAllOnPage = () => {
        if (allOnPageSelected) {
        const pageIds = new Set(paginatedUsers.map((u) => u.id));
        setSelectedIds((prev) => prev.filter((id) => !pageIds.has(id)));
        } else {
        const merged = new Set([...selectedIds, ...paginatedUsers.map((u) => u.id)]);
        setSelectedIds(Array.from(merged));
        }
    };

    const toggleSelectRow = (userId: string) => {
        setSelectedIds((prev) =>
        prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
        );
    };

    const handleResetFilters = () => {
        setSearchQuery('');
        setDateFilter('');
        setStatusFilter('ALL');
        setRoleFilter('ALL');
        setPage(1);
    };

    const handleCreateUser = (payload: { name: string; email: string; role: ManagedUserRole }) => {
        addUser(payload);
        setNotice(`Created ${payload.name} (${payload.email}) in Pending enrollment status.`);
        setPage(1);
    };

    const handleConfirmApprove = (userIds: string[]) => {
        // TODO: Call API POST /t/:slug/api/admin/users/bulk-approve-enrollment
        const sentCount = approveEnrollmentsBulk(userIds);
        setApproveDialog({ users: [], skippedCount: 0 });
        setActiveDrawerUserId(null);
        setSelectedIds([]);

        if (sentCount === 1) {
            const single = users.find((u) => u.id === userIds[0]);
            setNotice(
            `Approved enrollment and issued a 10-minute Magic Link to ${single?.email ?? 'selected user'}.`
            );
        } else if (sentCount > 1) {
            setNotice(`Approved enrollment and issued 10-minute Magic Links to ${sentCount} pending users.`);
        }
    };

    const handleConfirmBulkSuspend = (userIds: string[], reason: string) => {
        // TODO: Gọi API POST /t/:slug/api/admin/users/bulk-suspend khi Backend sẵn sàng
        const suspendedCount = suspendUsersBulk(userIds, reason);
        setSuspendDialog({ eligibleUsers: [], protectedAdmins: [], skippedNonActive: [] });
        setSelectedIds([]);

        if (suspendedCount > 0) {
            setNotice(
            `Suspended ${suspendedCount} account(s) and recorded the action in the Tenant Audit Log.`
            );
        }
    };

    const renderStatusPill = (status: ManagedUserStatus) => {
        if (status === 'ACTIVE') {
        return (
            <span className="status-pill status-pill--active">
            <span className="status-pill__dot" aria-hidden="true" />
            Active
            </span>
        );
        }
        if (status === 'PENDING_ENROLLMENT') {
        return <span className="status-pill status-pill--pending">Pending enrollment</span>;
        }
        return <span className="status-pill status-pill--danger">Suspended</span>;
    };

    return (
    <div className="stack">
        <div className="portal-page-header" style={{ marginBottom: 0 }}>
            <h1>User Management</h1>
            <p>Manage members, roles, and first-time enrollment approvals in {currentTenant.name}.</p>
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
            <button type="button" className="btn btn--primary" onClick={() => setIsCreateOpen(true)}>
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
                onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
                }}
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
                <option value="SUSPENDED">Suspended</option>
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
                    <span style={{ fontSize: '13px', fontWeight: 600 }}>Role:</span>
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

                <button type="button" className="link-btn" style={{ fontSize: '13px' }} onClick={handleResetFilters}>
                    Reset all filters
                </button>
            </div>
        )}

        {selectedIds.length > 0 && (
            <div className="admin-bulk-bar" role="region" aria-label="Bulk user actions">
                <div className="admin-bulk-bar__info">
                    <span>
                        Selected <b>{selectedIds.length}</b> user(s)
                    </span>
                    <span style={{ color: 'var(--fg-muted)' }}>&bull;</span>
                    <span>
                        <b>{eligiblePendingSelected.length}</b> pending
                    </span>
                    <span style={{ color: 'var(--fg-muted)' }}>&bull;</span>
                    <span>
                        <b>{suspendPreview.eligibleUsers.length}</b> suspendable
                    </span>
                </div>

                <div className="admin-bulk-bar__actions">
                    <button
                        type="button"
                        className="btn btn--primary"
                        style={{ minHeight: '34px', fontSize: '13px' }}
                        disabled={eligiblePendingSelected.length === 0}
                        title={
                        eligiblePendingSelected.length === 0
                            ? 'Only users in Pending enrollment status can receive an enrollment link.'
                            : 'Approve and send enrollment links to selected pending users'
                        }
                        onClick={() =>
                        setApproveDialog({
                            users: eligiblePendingSelected,
                            skippedCount: selectedUsers.length - eligiblePendingSelected.length,
                        })
                        }
                    >
                        <FontAwesomeIcon icon={ICONS.contact} />
                        <span>Approve &amp; Send ({eligiblePendingSelected.length})</span>
                    </button>

                    <button
                        type="button"
                        className="btn btn--danger"
                        style={{ minHeight: '34px', fontSize: '13px' }}
                        disabled={suspendPreview.eligibleUsers.length === 0}
                        title={
                        suspendPreview.eligibleUsers.length === 0
                            ? suspendPreview.protectedAdmins.length > 0
                            ? 'Cannot suspend the last active Administrator in this tenant.'
                            : 'Only Active users can be suspended.'
                            : 'Suspend selected active users'
                        }
                        onClick={() => setSuspendDialog(suspendPreview)}
                    >
                        <FontAwesomeIcon icon={ICONS.ban} />
                        <span>Suspend ({suspendPreview.eligibleUsers.length})</span>
                    </button>

                    <button
                        type="button"
                        className="btn"
                        style={{ minHeight: '34px', fontSize: '13px' }}
                        onClick={() => setSelectedIds([])}
                    >
                        Clear
                    </button>
                </div>
            </div>
        )}

        <div className="admin-table-wrap">
            <table className="admin-table">
            <thead>
                <tr>
                <th style={{ width: '44px' }}>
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
            <tbody>
                {paginatedUsers.map((u) => (
                <tr key={u.id}>
                    <td>
                    <input
                        type="checkbox"
                        aria-label={`Select ${u.name}`}
                        checked={selectedIds.includes(u.id)}
                        onChange={() => toggleSelectRow(u.id)}
                    />
                    </td>
                    <td>
                    <div className="admin-user-cell">
                        <div className="admin-user-avatar" aria-hidden="true">
                        {getInitials(u.name)}
                        </div>
                        <div>
                        <div style={{ fontWeight: 600 }}>{u.name}</div>
                        <div style={{ fontSize: '12px', color: 'var(--fg-muted)' }}>{u.email}</div>
                        </div>
                    </div>
                    </td>
                    <td>{u.role === 'ADMIN' ? 'Administrator' : 'User'}</td>
                    <td style={{ fontFamily: 'var(--mono)' }}>{u.passkeyCount}</td>
                    <td style={{ fontFamily: 'var(--mono)', fontSize: '13px', color: 'var(--fg-muted)' }}>
                    {u.lastLogin}
                    </td>
                    <td>{renderStatusPill(u.status)}</td>
                    <td>
                    <button
                        type="button"
                        className="admin-action-link"
                        onClick={() => setActiveDrawerUserId(u.id)}
                    >
                        Action
                    </button>
                    </td>
                </tr>
                ))}

                {paginatedUsers.length === 0 && (
                <tr>
                    <td colSpan={7} style={{ textAlign: 'center', color: 'var(--fg-muted)', padding: 'var(--space-6)' }}>
                    No users match your current search or filter criteria.
                    </td>
                </tr>
                )}
            </tbody>
            </table>
        </div>

        
        <AdminPagination
            totalItems={filteredUsers.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
        />

        {/* Modals & Drawer */}
        <CreateUserModal
            isOpen={isCreateOpen}
            tenantName={currentTenant.name}
            existingEmails={users.map((u) => u.email)}
            onClose={() => setIsCreateOpen(false)}
            onCreate={handleCreateUser}
        />

        <UserActionDrawer
            user={activeDrawerUser}
            isLastActiveAdmin={
                Boolean(activeDrawerUser) &&
                activeDrawerUser?.role === 'ADMIN' &&
                activeDrawerUser?.status === 'ACTIVE' &&
                activeAdminCount <= 1
            }
            onClose={() => setActiveDrawerUserId(null)}
            onRequestApproveEnrollment={(target) =>
                setApproveDialog({ users: [target], skippedCount: 0 })
            }
            onToggleRole={(userId) => {
            toggleUserRole(userId);
            setNotice('Updated user role and recorded the change in Audit Log.');
            }}
            onToggleSuspend={(userId) => {
            toggleUserSuspend(userId);
            setNotice('Updated user status and recorded the change in Audit Log.');
            }}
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
                setSuspendDialog({ eligibleUsers: [], protectedAdmins: [], skippedNonActive: [] })
            }
            onConfirm={handleConfirmBulkSuspend}
        />
    </div>
    );
}