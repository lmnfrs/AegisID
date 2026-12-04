import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import BrandLogo from './BrandLogo';
import ThemeToggle from './ThemeToggle';
import { usePortal } from '../context/PortalContext';
import { ICONS } from '../lib/icons';
import './dash/portal.css';

export default function UserPortalShell() {
  const navigate = useNavigate();
  const { slug } = useParams();
  const { tenants, currentTenant, switchTenant } = usePortal();

  const dashPath = (section: string) => (slug ? `/t/${encodeURIComponent(slug)}/dash/${section}` : '/');

  const [isTenantMenuOpen, setIsTenantMenuOpen] = useState(false);
  const [tenantQuery, setTenantQuery] = useState('');
  const [showHelpModal, setShowHelpModal] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(event.target as Node)) {
        setIsTenantMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const filteredTenants = tenants.filter(
    (t) =>
      t.name.toLowerCase().includes(tenantQuery.toLowerCase()) ||
      t.slug.toLowerCase().includes(tenantQuery.toLowerCase())
  );

  const handleSelectTenant = (tenantId: string) => {
    switchTenant(tenantId);
    setIsTenantMenuOpen(false);
    setTenantQuery('');
  };

  const handleLogout = () => {
    // TODO: Call POST /t/:slug/api/v1/login/logout to revoke the SSO session cookie
    navigate('/', { replace: true });
  };

  return (
    <div className="portal">
      {/* Top Navigation Bar */}
      <header className="portal-topbar">
        <div className="portal-topbar__left">
          <BrandLogo height={28} />
          <div className="portal-topbar__divider" aria-hidden="true" />

          {/* Tenant Switcher Dropdown */}
          <div className="tenant-switcher" ref={switcherRef}>
            <button
              type="button"
              className="tenant-switcher__trigger"
              aria-expanded={isTenantMenuOpen}
              aria-haspopup="listbox"
              onClick={() => setIsTenantMenuOpen((prev) => !prev)}
            >
              <span>{currentTenant.name}</span>
              <span className={`badge ${currentTenant.role === 'ADMIN' ? 'badge--danger' : 'badge--info'}`}>
                {currentTenant.role === 'ADMIN' ? 'Admin' : 'User'}
              </span>
              <FontAwesomeIcon
                icon={ICONS.chevronDown}
                style={{ fontSize: '12px', color: 'var(--fg-muted)' }}
              />
            </button>

            {isTenantMenuOpen && (
              <div className="tenant-switcher__menu" role="dialog" aria-label="Switch tenant">
                <div className="tenant-switcher__header">Switch tenant</div>
                <div style={{ position: 'relative' }}>
                  <FontAwesomeIcon
                    icon={ICONS.search}
                    style={{
                      position: 'absolute',
                      left: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      fontSize: '13px',
                      color: 'var(--fg-muted)',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    type="text"
                    className="input"
                    placeholder="Find tenant"
                    value={tenantQuery}
                    onChange={(e) => setTenantQuery(e.target.value)}
                    style={{ minHeight: '34px', fontSize: '13px', paddingLeft: '32px' }}
                  />
                </div>

                <ul className="tenant-switcher__list" role="listbox">
                  {filteredTenants.map((tenant) => {
                    const isCurrent = tenant.id === currentTenant.id;
                    return (
                      <li key={tenant.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={isCurrent}
                          className="tenant-switcher__item"
                          onClick={() => handleSelectTenant(tenant.id)}
                        >
                          <span>
                            {tenant.name}
                            <span style={{ display: 'block', fontSize: '11px', color: 'var(--fg-muted)' }}>
                              {tenant.slug}
                            </span>
                          </span>
                          {isCurrent && <span className="badge badge--outline">Current</span>}
                        </button>
                      </li>
                    );
                  })}
                  {filteredTenants.length === 0 && (
                    <li style={{ padding: '8px 10px', fontSize: '13px', color: 'var(--fg-muted)' }}>
                      No matching tenant
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>
        </div>

        <div className="portal-topbar__right">
          <ThemeToggle />
          <button type="button" className="portal-icon-btn" onClick={() => setShowHelpModal((prev) => !prev)}>
            <FontAwesomeIcon icon={ICONS.help} />
            <span>Help</span>
          </button>
          <button type="button" className="portal-icon-btn portal-icon-btn--danger" onClick={handleLogout}>
            <FontAwesomeIcon icon={ICONS.logout} />
            <span>Log out</span>
          </button>
        </div>
      </header>

      {/* Main Container: Sidebar + Outlet */}
      <div className="portal-body">
        <aside className="portal-sidebar" aria-label="Dashboard navigation">
          <div>
            <div className="portal-nav__group-title">Profile</div>
            <nav className="portal-nav__list">
              <NavLink to={dashPath('profile')} className="portal-nav__link">
                <FontAwesomeIcon icon={ICONS.profile} fixedWidth />
                <span>User Profile</span>
              </NavLink>
            </nav>
          </div>

          <div>
            <div className="portal-nav__group-title">Security</div>
            <nav className="portal-nav__list">
              <NavLink to={dashPath('passkey')} className="portal-nav__link">
                <FontAwesomeIcon icon={ICONS.passkey} fixedWidth />
                <span>Passkey Manager</span>
              </NavLink>
              <NavLink to={dashPath('recovery')} className="portal-nav__link">
                <FontAwesomeIcon icon={ICONS.totp} fixedWidth />
                <span>TOTP Recovery</span>
              </NavLink>
              <NavLink to={dashPath('activity')} className="portal-nav__link">
                <FontAwesomeIcon icon={ICONS.activity} fixedWidth />
                <span>Activity Log</span>
              </NavLink>
            </nav>
          </div>

          <div>
            <div className="portal-nav__group-title">Setting &amp; Support</div>
            <nav className="portal-nav__list">
              <NavLink to={dashPath('settings')} className="portal-nav__link">
                <FontAwesomeIcon icon={ICONS.settings} fixedWidth />
                <span>Settings</span>
              </NavLink>
              <NavLink to={dashPath('contact')} className="portal-nav__link">
                <FontAwesomeIcon icon={ICONS.contact} fixedWidth />
                <span>Contact Us</span>
              </NavLink>
            </nav>
          </div>

          {currentTenant.role === 'ADMIN' && (
            <div style={{ paddingTop: 'var(--space-2)', borderTop: '1px solid var(--border)' }}>
              <NavLink to={slug ? `/t/${encodeURIComponent(slug)}/admin` : '/'} className="btn btn--primary btn--block" style={{ textDecoration: 'none' }}>
                <FontAwesomeIcon icon={ICONS.adminShield} />
                <span>Admin Console</span>
                <FontAwesomeIcon icon={ICONS.arrowRight} />
              </NavLink>
            </div>
          )}
        </aside>

        <main className="portal-main">
          {showHelpModal && (
            <div className="alert alert--info" style={{ marginBottom: 'var(--space-4)', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: '13px' }}>
                <b>AegisID Support:</b> Use Passkey (Touch ID / Face ID / Windows Hello) for passwordless login. If you lose your primary device, use a backup Passkey or the TOTP Recovery flow.          
              </div>
              <button type="button" className="btn" style={{ minHeight: '32px' }} onClick={() => setShowHelpModal(false)}>
                Close
              </button>
            </div>
          )}

          <Outlet />
        </main>
      </div>
    </div>
  );
}