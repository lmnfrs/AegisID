import { Fragment, lazy, Suspense } from 'react';
import type { ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { DevLayout } from './pages/dev/DevLayout';
import { devPages } from './pages/dev/devPages';
import { Home } from './pages/Home';
import './App.css';
import Enrollment from './pages/Enrollment';
import Recovery from './pages/Recovery';
import VerifyEmail from './pages/VerifyEmail';
import Login from './pages/Login';
import Authorize from './pages/Authorize';
import { ThemeProvider } from './context/ThemeContext';
import { useSessionMe } from './context/sessionMe';
import UserPortalShell from './components/portal/UserPortalShell';
import RequireSession from './components/portal/RequireSession';
import DashProfile from './pages/dash/DashProfile';
import DashPasskeys from './pages/dash/DashPasskeys';
import DashAddPasskey from './pages/dash/DashAddPasskey';
import DashTotp from './pages/dash/DashTotp';
import DashActivity from './pages/dash/DashActivity';
import { AdminProvider } from './context/mock/AdminContext';
import TenantRoleGuard from './components/portal/TenantRoleGuard';
import AdminServices from './pages/admin/AdminServices';
import AdminAuditLog from './pages/admin/AdminAuditLog';
import AdminRecoveryRequests from './pages/admin/AdminRecoveryRequests';
import SessionScopeGuard from './components/portal/SessionScopeGuard';
import LogoutPage from './pages/Logout';
import StepUp from './pages/StepUp';
import NotFoundPage from './pages/NotFoundPage';

const DevIndex = lazy(() => import('./pages/dev/DevIndex').then((m) => ({ default: m.DevIndex })));
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers'));

// Single gate for every dev route: dev server, or an explicit VITE_SHOW_DEV=true build.
const showDev = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV === 'true';

// Remounts the portal subtree when the signed-in tenant or user changes so no state carries across accounts.
function SessionBoundary({ children }: { children: ReactNode }) {
  const me = useSessionMe();
  return <Fragment key={JSON.stringify([me.tenantSlug, me.tenantId, me.userId])}>{children}</Fragment>;
}

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/logout" element={<LogoutPage />} />
          <Route path="/" element={<Home />} />
          <Route path="/t/:slug/login" element={<Login />} />
          <Route path="/t/:slug/authorize" element={<Authorize />} />
          <Route path="/t/:slug/enroll" element={<Enrollment />} />
          <Route path="/t/:slug/recovery" element={<Recovery />} />
          <Route path="/t/:slug/verify-email" element={<VerifyEmail />} />
          <Route element={<SessionScopeGuard />}>
            {/* RequireSession sits on the /t/:slug route so useParams() yields the slug for the session check. */}
            <Route path="/t/:slug" element={<RequireSession />}>
              <Route path="stepup" element={<StepUp />} />
              <Route
                element={
                  <SessionBoundary>
                    <AdminProvider>
                      <UserPortalShell />
                    </AdminProvider>
                  </SessionBoundary>
                }
              >
                {/* User Portal */}
                <Route path="dash" element={<Navigate to="profile" replace />} />
                <Route path="dash/profile" element={<DashProfile />} />
                <Route path="dash/passkey" element={<DashPasskeys />} />
                <Route path="dash/passkey/add" element={<DashAddPasskey />} />
                <Route path="dash/recovery" element={<DashTotp />} />
                <Route path="dash/activity" element={<DashActivity />} />
                <Route
                  path="dash/settings"
                  element={
                    <div className="card">
                      <h3 className="card__title">Settings</h3>
                      <p className="card__desc">Customize display preferences for your AegisID portal.</p>
                    </div>
                  }
                />
                <Route
                  path="dash/contact"
                  element={
                    <div className="card">
                      <h3 className="card__title">Contact Us</h3>
                      <p className="card__desc">Contact your Tenant Administrator for identity verification or assisted recovery.</p>
                    </div>
                  }
                />

                {/* Admin Portal */}
                <Route element={<TenantRoleGuard />}>
                  <Route path="admin" element={<Navigate to="users" replace />} />
                  <Route
                    path="admin/users"
                    element={<Suspense fallback={<p role="status">Loading users...</p>}><AdminUsers /></Suspense>}
                  />
                  <Route path="admin/services" element={<AdminServices />} />
                  <Route path="admin/audit-log" element={<AdminAuditLog />} />
                  <Route path="admin/recovery-request" element={<AdminRecoveryRequests />} />
                </Route>
              </Route>
            </Route>
          </Route>
          {showDev && (
            // Dev shell: one nav bar, every dev page rendered in its Outlet (no full reloads)
            <Route path="/dev" element={<DevLayout />}>
              <Route index element={<DevIndex />} />
              {devPages.map(({ path, Component }) => (
                <Route key={path} path={path} element={<Component />} />
              ))}
            </Route>
          )}

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  );
}
