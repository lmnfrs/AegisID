import { useEffect, useMemo, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { usePortal } from "../../context/mock/PortalContext";
import { useAdmin } from "../../context/mock/AdminContext";
import type { OidcClientType, OidcService } from "../../context/mock/AdminContext";
import AdminPagination from "../../components/admin/AdminPagination";
import CreateServiceModal, {
  AVAILABLE_OIDC_SCOPES,
} from "../../components/admin/CreateServiceModal";
import SecretOneTimeModal from "../../components/admin/SecretOneTimeModal";
import ClientConfigDrawer from "../../components/admin/ClientConfigDrawer";
import BulkServiceStatusDialog from "../../components/admin/BulkServiceStatusDialog";
import { ICONS } from "../../lib/icons";

type ServiceStatusFilter = "ALL" | OidcService["status"];

export default function AdminServices() {
  const { currentTenant } = usePortal();
  const { services, addService, updateService, setServicesStatusBulk } =
    useAdmin();

  const [searchQuery, setSearchQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<ServiceStatusFilter>("ALL");
  const [scopeFilter, setScopeFilter] = useState<string>("ALL");
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createdSecretPayload, setCreatedSecretPayload] = useState<{
    service: OidcService;
    oneTimeSecret: string;
  } | null>(null);
  const [activeDrawerServiceId, setActiveDrawerServiceId] = useState<
    string | null
  >(null);
  const [bulkStatusDialog, setBulkStatusDialog] = useState<{
    services: OidcService[];
    targetStatus: OidcService["status"];
    skippedCount: number;
  }>({ services: [], targetStatus: "INACTIVE", skippedCount: 0 });
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIds([]);
    setActiveDrawerServiceId(null);
    setCreatedSecretPayload(null);
    setBulkStatusDialog({
      services: [],
      targetStatus: "INACTIVE",
      skippedCount: 0,
    });
    setPage(1);
  }, [currentTenant.id]);

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((s) => {
      if (
        q &&
        !s.id.toLowerCase().includes(q) &&
        !s.name.toLowerCase().includes(q) &&
        !s.clientId.toLowerCase().includes(q) &&
        !s.url.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (dateFilter && s.createdAt !== dateFilter) return false;
      if (statusFilter !== "ALL" && s.status !== statusFilter) return false;
      if (scopeFilter !== "ALL" && !s.scopes.includes(scopeFilter))
        return false;
      return true;
    });
  }, [services, searchQuery, dateFilter, statusFilter, scopeFilter]);

  const paginatedServices = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredServices.slice(start, start + pageSize);
  }, [filteredServices, page, pageSize]);

  const activeDrawerService = useMemo(
    () => services.find((s) => s.id === activeDrawerServiceId) ?? null,
    [services, activeDrawerServiceId],
  );

  const selectedServices = useMemo(() => {
    const idSet = new Set(selectedIds);
    return services.filter((s) => idSet.has(s.id));
  }, [services, selectedIds]);

  const eligibleToActivate = useMemo(
    () => selectedServices.filter((s) => s.status === "INACTIVE"),
    [selectedServices],
  );

  const eligibleToDeactivate = useMemo(
    () => selectedServices.filter((s) => s.status === "ACTIVE"),
    [selectedServices],
  );

  const allOnPageSelected =
    paginatedServices.length > 0 &&
    paginatedServices.every((s) => selectedIds.includes(s.id));

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      const pageIds = new Set(paginatedServices.map((s) => s.id));
      setSelectedIds((prev) => prev.filter((id) => !pageIds.has(id)));
    } else {
      const merged = new Set([
        ...selectedIds,
        ...paginatedServices.map((s) => s.id),
      ]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleSelectRow = (serviceId: string) => {
    setSelectedIds((prev) =>
      prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : [...prev, serviceId],
    );
  };

  const handleResetFilters = () => {
    setSearchQuery("");
    setDateFilter("");
    setStatusFilter("ALL");
    setScopeFilter("ALL");
    setPage(1);
  };

  const handleCreateService = (payload: {
    name: string;
    clientId?: string;
    clientType: OidcClientType;
    url: string;
    redirectUris: string[];
    postLogoutRedirectUris: string[];
    scopes: string[];
  }) => {
    const created = addService(payload);
    setIsCreateOpen(false);
    if (created.oneTimeSecret) {
      setCreatedSecretPayload({
        service: created.service,
        oneTimeSecret: created.oneTimeSecret,
      });
      setNotice(
        `Registered confidential OIDC service "${created.service.name}" (${created.service.clientId}).`,
      );
    } else {
      setNotice(
        `Registered public OIDC service "${created.service.name}" (${created.service.clientId}) with PKCE S256 (no client secret).`,
      );
    }
    setPage(1);
  };

  const handleSaveServiceConfig = (
    serviceId: string,
    patch: Partial<
      Pick<
        OidcService,
        | "name"
        | "url"
        | "status"
        | "redirectUris"
        | "postLogoutRedirectUris"
        | "scopes"
      >
    >,
  ) => {
    updateService(serviceId, patch);
    setNotice(
      `Updated configuration for ${patch.name ?? serviceId} and recorded the change in Audit Log.`,
    );
  };

  const handleConfirmBulkStatus = (
    serviceIds: string[],
    nextStatus: OidcService["status"],
    reason: string,
  ) => {
    // TODO: Gọi API POST /t/:slug/api/admin/clients/bulk-status khi Backend sẵn sàng
    const updatedCount = setServicesStatusBulk(serviceIds, nextStatus, reason);
    setBulkStatusDialog({
      services: [],
      targetStatus: "INACTIVE",
      skippedCount: 0,
    });
    setSelectedIds([]);

    if (updatedCount > 0) {
      setNotice(
        `${nextStatus === "ACTIVE" ? "Activated" : "Deactivated"} ${updatedCount} OIDC service(s) and recorded the change in Audit Log.`,
      );
    }
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Services</h1>
        <p>
          Register and manage OIDC client applications connected to{" "}
          {currentTenant.name}.
        </p>
      </div>

      {notice && (
        <div
          className="alert alert--success"
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div
            className="row"
            style={{ gap: "var(--space-2)", fontSize: "13px" }}
          >
            <FontAwesomeIcon icon={ICONS.check} />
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
          <span>Add Service</span>
        </button>

        <div className="admin-search">
          <FontAwesomeIcon icon={ICONS.search} className="admin-search__icon" />
          <input
            type="text"
            className="input"
            aria-label="Search services"
            placeholder="Search by Service ID, name, Client ID, or URL"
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
            aria-label="Filter by service status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as ServiceStatusFilter);
              setPage(1);
            }}
          >
            <option value="ALL">Status: All</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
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
            <span style={{ fontSize: "13px", fontWeight: 600 }}>
              OIDC Scope:
            </span>
            <label className="filter-control">
              <select
                aria-label="Filter by scope"
                value={scopeFilter}
                onChange={(e) => {
                  setScopeFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="ALL">All scopes</option>
                {AVAILABLE_OIDC_SCOPES.map((scope) => (
                  <option key={scope} value={scope}>
                    {scope}
                  </option>
                ))}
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
          aria-label="Bulk service actions"
        >
          <div className="admin-bulk-bar__info">
            <span>
              Selected <b>{selectedIds.length}</b> service(s)
            </span>
            <span style={{ color: "var(--fg-muted)" }}>&bull;</span>
            <span>
              <b>{eligibleToActivate.length}</b> inactive
            </span>
            <span style={{ color: "var(--fg-muted)" }}>&bull;</span>
            <span>
              <b>{eligibleToDeactivate.length}</b> active
            </span>
          </div>

          <div className="admin-bulk-bar__actions">
            <button
              type="button"
              className="btn btn--primary"
              style={{ minHeight: "34px", fontSize: "13px" }}
              disabled={eligibleToActivate.length === 0}
              title={
                eligibleToActivate.length === 0
                  ? "Only Inactive services can be activated."
                  : "Activate selected inactive services"
              }
              onClick={() =>
                setBulkStatusDialog({
                  services: eligibleToActivate,
                  targetStatus: "ACTIVE",
                  skippedCount:
                    selectedServices.length - eligibleToActivate.length,
                })
              }
            >
              <FontAwesomeIcon icon={ICONS.check} />
              <span>Activate ({eligibleToActivate.length})</span>
            </button>

            <button
              type="button"
              className="btn btn--danger"
              style={{ minHeight: "34px", fontSize: "13px" }}
              disabled={eligibleToDeactivate.length === 0}
              title={
                eligibleToDeactivate.length === 0
                  ? "Only Active services can be deactivated."
                  : "Deactivate selected active services"
              }
              onClick={() =>
                setBulkStatusDialog({
                  services: eligibleToDeactivate,
                  targetStatus: "INACTIVE",
                  skippedCount:
                    selectedServices.length - eligibleToDeactivate.length,
                })
              }
            >
              <FontAwesomeIcon icon={ICONS.ban} />
              <span>Deactivate ({eligibleToDeactivate.length})</span>
            </button>

            <button
              type="button"
              className="btn"
              style={{ minHeight: "34px", fontSize: "13px" }}
              onClick={() => setSelectedIds([])}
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
              <th style={{ width: "44px" }}>
                <input
                  type="checkbox"
                  aria-label="Select all services on this page"
                  checked={allOnPageSelected}
                  onChange={toggleSelectAllOnPage}
                />
              </th>
              <th>Service ID</th>
              <th>Service</th>
              <th>Status</th>
              <th>URL</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {paginatedServices.map((s) => (
              <tr key={s.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Select ${s.name}`}
                    checked={selectedIds.includes(s.id)}
                    onChange={() => toggleSelectRow(s.id)}
                  />
                </td>
                <td
                  style={{
                    fontFamily: "var(--mono)",
                    fontSize: "13px",
                    fontWeight: 600,
                  }}
                >
                  {s.id}
                </td>
                <td>
                  <div className="row" style={{ gap: "6px" }}>
                    <span style={{ fontWeight: 600 }}>{s.name}</span>
                    <span className="badge" style={{ fontSize: "11px" }}>
                      {s.clientType === "PUBLIC" ? "Public" : "Confidential"}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: "12px",
                      fontFamily: "var(--mono)",
                      color: "var(--fg-muted)",
                    }}
                  >
                    {s.clientId}
                  </div>
                </td>
                <td>
                  {s.status === "ACTIVE" ? (
                    <span className="status-pill status-pill--success">
                      Active
                    </span>
                  ) : (
                    <span className="status-pill status-pill--danger">
                      Inactive
                    </span>
                  )}
                </td>
                <td
                  style={{
                    fontFamily: "var(--mono)",
                    fontSize: "13px",
                    color: "var(--fg-muted)",
                  }}
                >
                  {s.url}
                </td>
                <td>
                  <button
                    type="button"
                    className="admin-action-link"
                    onClick={() => setActiveDrawerServiceId(s.id)}
                  >
                    Action
                  </button>
                </td>
              </tr>
            ))}

            {paginatedServices.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  style={{
                    textAlign: "center",
                    color: "var(--fg-muted)",
                    padding: "var(--space-6)",
                  }}
                >
                  No services match your current search or filter criteria.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminPagination
        totalItems={filteredServices.length}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

      <CreateServiceModal
        isOpen={isCreateOpen}
        tenantName={currentTenant.name}
        existingClientIds={services.map((s) => s.clientId)}
        onClose={() => setIsCreateOpen(false)}
        onCreate={handleCreateService}
      />

      <SecretOneTimeModal
        service={createdSecretPayload?.service ?? null}
        oneTimeSecret={createdSecretPayload?.oneTimeSecret ?? null}
        onClose={() => setCreatedSecretPayload(null)}
      />

      <ClientConfigDrawer
        service={activeDrawerService}
        onClose={() => setActiveDrawerServiceId(null)}
        onSave={handleSaveServiceConfig}
      />

      <BulkServiceStatusDialog
        services={bulkStatusDialog.services}
        targetStatus={bulkStatusDialog.targetStatus}
        skippedCount={bulkStatusDialog.skippedCount}
        onCancel={() =>
          setBulkStatusDialog({
            services: [],
            targetStatus: "INACTIVE",
            skippedCount: 0,
          })
        }
        onConfirm={handleConfirmBulkStatus}
      />
    </div>
  );
}
