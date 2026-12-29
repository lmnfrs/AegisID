import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useSessionMe } from "../../context/sessionMe";
import { ICONS } from "../../lib/icons";
import {
  forgetTenant,
  readKnownTenants,
  rememberTenant,
} from "../../lib/knownTenants";
import type { KnownTenant } from "../../lib/knownTenants";
import { tenantPathFor } from "../../lib/tenantPath";

export default function TenantMenu() {
  const me = useSessionMe();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [tenants, setTenants] = useState<KnownTenant[]>([]);

  // The session was confirmed by the server before this renders, so this tenant can be remembered.
  useEffect(() => {
    rememberTenant({ slug: me.tenantSlug, name: me.tenantName });
  }, [me.tenantSlug, me.tenantName]);

  const others = tenants.filter((t) => t.slug !== me.tenantSlug);

  const closeMenu = () => {
    if (detailsRef.current) detailsRef.current.open = false;
  };

  return (
    <details
      className="portal-tenant"
      ref={detailsRef}
      onToggle={(event) => {
        if (event.currentTarget.open) setTenants(readKnownTenants());
      }}
    >
      <summary className="portal-tenant__trigger">
        <span>{me.tenantName}</span>
        <span
          className={`badge ${me.role === "admin" ? "badge--danger" : "badge--info"}`}
        >
          {me.role === "admin" ? "Admin" : "User"}
        </span>
        <FontAwesomeIcon icon={ICONS.chevronDown} aria-hidden="true" />
      </summary>
      <ul className="portal-tenant__list" aria-label="Tenants">
        <li className="portal-tenant__item">
          <span>
            {me.tenantName}
            <code className="portal-tenant__slug">{me.tenantSlug}</code>
          </span>
          <span className="badge badge--info">Current</span>
        </li>
        {others.map((tenant) => (
          <li key={tenant.slug} className="portal-tenant__item">
            <Link
              to={tenantPathFor(tenant.slug, "/dash")}
              className="portal-tenant__link"
              onClick={closeMenu}
            >
              {tenant.name}
              <code className="portal-tenant__slug">{tenant.slug}</code>
            </Link>
            <button
              type="button"
              className="inline-icon-btn"
              aria-label={`Remove ${tenant.name} from this list`}
              onClick={() => setTenants(forgetTenant(tenant.slug))}
            >
              <FontAwesomeIcon icon={ICONS.close} />
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
