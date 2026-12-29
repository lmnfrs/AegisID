import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useSessionMe } from "../../context/sessionMe";
import { createService } from "../../lib/adminServices";
import type { OidcService, ServiceStatus } from "../../lib/adminServices";
import AdminPagination from "../../components/admin/AdminPagination";
import CreateServiceModal from "../../components/admin/CreateServiceModal";
import { AVAILABLE_OIDC_SCOPES } from "../../lib/oidcScopes";
import type { CreateServiceInput } from "../../components/admin/CreateServiceModal";
import ClientConfigDrawer from "../../components/admin/ClientConfigDrawer";
import { ICONS } from "../../lib/icons";
import { tenantPathFor } from "../../lib/tenantPath";

type ServicesPage = {
  ok: true;
  services: OidcService[];
  total: number;
  page: number;
  pageSize: number;
};

function renderStatusPill(service: OidcService) {
  if (service.status === "active") {
    return (
      <span className="status-pill status-pill--active">
        <span className="status-pill__dot" aria-hidden="true" />
        Active
      </span>
    );
  }
  return <span className="status-pill status-pill--danger">Disabled</span>;
}

export default function AdminServices() {
  const { tenantName, tenantSlug } = useSessionMe();

  const [searchQuery, setSearchQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<ServiceStatus | "">("");
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{ key: string; data: ServicesPage | null } | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [activeDrawerService, setActiveDrawerService] = useState<OidcService | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const search = searchQuery.trim();
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (search) query.set("q", search);
  if (dateFilter) query.set("date", dateFilter);
  if (statusFilter) query.set("status", statusFilter);

  const servicesUrl = tenantPathFor(tenantSlug, "/api/v1/admin/services");
  const url = `${servicesUrl}?${query}`;
  const key = JSON.stringify([url, attempt]);
  const result = settled?.key === key ? settled : null;
  const paginatedServices = result?.data?.services ?? [];

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch(url, {
          credentials: "same-origin",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Unable to load services");
        const data = await response.json() as ServicesPage | null;
        if (data?.ok !== true || !Array.isArray(data.services)) {
          throw new Error("Invalid services response");
        }
        if (!controller.signal.aborted) setSettled({ key, data });
      } catch {
        if (!controller.signal.aborted) setSettled({ key, data: null });
      }
    }

    const timer = window.setTimeout(() => void load(), 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [url, key]);

  const pageIds = paginatedServices.map((service) => service.clientId);
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));

  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => allOnPageSelected
      ? prev.filter((id) => !pageIds.includes(id))
      : [...new Set([...prev, ...pageIds])]);
  };

  const toggleSelectRow = (clientId: string) => {
    setSelectedIds((prev) =>
      prev.includes(clientId) ? prev.filter((id) => id !== clientId) : [...prev, clientId],
    );
  };

  const handleResetFilters = () => {
    setSearchQuery("");
    setDateFilter("");
    setStatusFilter("");
    setPage(1);
  };

  const openCreateModal = () => {
    setNotice(null);
    setIsCreateOpen(true);
  };

  const openDrawer = (service: OidcService) => {
    setNotice(null);
    setActiveDrawerService(service);
  };

  // Reload on close, so reopening an app after a 409 shows its current values.
  const closeDrawer = () => {
    setActiveDrawerService(null);
    setAttempt((value) => value + 1);
  };

  const handleServiceSaved = (service: OidcService) => {
    setActiveDrawerService(null);
    setNotice(`Saved changes to ${service.name}.`);
    setAttempt((value) => value + 1);
  };

  const handleCreateService = async (input: CreateServiceInput) => {
    await createService(tenantSlug, input);

    setIsCreateOpen(false);
    handleResetFilters();
    setAttempt((value) => value + 1);
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Services</h1>
        <p>
          Register and manage OIDC client applications connected to{" "}
          {tenantName}.
        </p>
      </div>

      {notice && (
        <div
          className="alert alert--success"
          role="status"
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div className="row" style={{ gap: "var(--space-2)", fontSize: "13px" }}>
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
          onClick={openCreateModal}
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
            placeholder="Search by name, client ID, or redirect URI"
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
            aria-label="Filter by created date (UTC)"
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
              setStatusFilter(e.target.value as ServiceStatus | "");
              setPage(1);
            }}
          >
            <option value="">Status: All</option>
            <option value="active">Active</option>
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
            <span style={{ fontSize: "13px", fontWeight: 600 }}>
              OIDC Scope:
            </span>
            <label className="filter-control">
              <select
                aria-label="Filter by scope"
                disabled
                title="Per-client scope settings are unavailable"
              >
                <option>All scopes</option>
                {AVAILABLE_OIDC_SCOPES.map((scope) => (
                  <option key={scope}>{scope}</option>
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
            <span style={{ color: "var(--fg-muted)" }}>Bulk changes are unavailable. Change apps one at a time.</span>
          </div>

          <div className="admin-bulk-bar__actions">
            <button
              type="button"
              className="btn btn--primary"
              style={{ minHeight: "34px", fontSize: "13px" }}
              disabled
            >
              <FontAwesomeIcon icon={ICONS.check} />
              <span>Activate</span>
            </button>

            <button
              type="button"
              className="btn btn--danger"
              style={{ minHeight: "34px", fontSize: "13px" }}
              disabled
            >
              <FontAwesomeIcon icon={ICONS.ban} />
              <span>Deactivate</span>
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
                  disabled={pageIds.length === 0}
                  onChange={toggleSelectAllOnPage}
                />
              </th>
              <th>Service ID</th>
              <th>Service</th>
              <th>Status</th>
              <th>Redirect URI</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {paginatedServices.map((service) => (
              <tr key={service.clientId}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Select ${service.name}`}
                    checked={selectedIds.includes(service.clientId)}
                    onChange={() => toggleSelectRow(service.clientId)}
                  />
                </td>
                <td
                  style={{
                    fontFamily: "var(--mono)",
                    fontSize: "13px",
                    fontWeight: 600,
                  }}
                >
                  {service.clientId}
                </td>
                <td>
                  <div className="row" style={{ gap: "6px" }}>
                    <span style={{ fontWeight: 600 }}>{service.name}</span>
                    <span className="badge" style={{ fontSize: "11px" }}>
                      Public
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: "12px",
                      fontFamily: "var(--mono)",
                      color: "var(--fg-muted)",
                    }}
                  >
                    {service.clientId}
                  </div>
                </td>
                <td>{renderStatusPill(service)}</td>
                <td
                  style={{
                    fontFamily: "var(--mono)",
                    fontSize: "13px",
                    color: "var(--fg-muted)",
                  }}
                >
                  <span style={{ overflowWrap: "anywhere" }}>{service.redirectUri}</span>
                </td>
                <td>
                  <button
                    type="button"
                    className="admin-action-link"
                    onClick={() => openDrawer(service)}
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
                  {!result ? (
                    <span role="status">Loading services…</span>
                  ) : !result.data ? (
                    <span role="alert">
                      Could not load services.{" "}
                      <button type="button" className="link-btn" onClick={() => setAttempt((value) => value + 1)}>
                        Retry
                      </button>
                    </span>
                  ) : search || dateFilter || statusFilter ? (
                    "No services match your current search or filter criteria."
                  ) : (
                    "No OIDC apps registered for this tenant."
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminPagination
        windowPages
        totalItems={settled?.data?.total ?? 0}
        page={result?.data?.page ?? page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />

      {isCreateOpen && (
        <CreateServiceModal
          tenantSlug={tenantSlug}
          tenantName={tenantName}
          onClose={() => setIsCreateOpen(false)}
          onCreate={handleCreateService}
        />
      )}

      <ClientConfigDrawer
        tenantSlug={tenantSlug}
        service={activeDrawerService}
        onClose={closeDrawer}
        onSaved={handleServiceSaved}
      />
    </div>
  );
}
