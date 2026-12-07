import { useEffect, useState } from 'react';
import OidcInspectorPanel from './OidcInspectorPanel';
import {
  buildAuthorizeRedirectUrl,
  buildGlobalLogoutUrl,
  clearRpSession,
  completeOidcCallback,
  readRpSession,
} from './oidc';
import type { RpSession } from './oidc';
import { getActiveServiceProfile, getIdpBaseUrl } from './serviceProfiles';
import type { ServiceProfile } from './serviceProfiles';

function CallbackView({
  idpBaseUrl,
  profile,
  onDone,
}: {
  idpBaseUrl: string;
  profile: ServiceProfile;
  onDone: (session: RpSession) => void;
}) {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    completeOidcCallback(idpBaseUrl, profile, window.location.search)
      .then((session) => {
        if (!active) return;
        window.history.replaceState({}, '', '/dashboard');
        onDone(session);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'OIDC callback verification failed.');
      });

    return () => {
      active = false;
    };
  }, [idpBaseUrl, onDone, profile]);

  if (error) {
    return (
      <main className="rp-center">
        <div className="rp-card rp-stack" style={{ maxWidth: '520px', width: '100%' }}>
          <div className="rp-badge-tenant">{profile.scopeBanner}</div>
          <h2 style={{ margin: 0 }}>OIDC Callback Rejected</h2>
          <div className="rp-alert-error">{error}</div>
          <button
            type="button"
            className="rp-btn rp-btn-primary"
            onClick={() => window.location.assign('/')}
          >
            Back to {profile.name}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="rp-center">
      <div className="rp-card rp-stack" style={{ maxWidth: '440px', width: '100%', textAlign: 'center' }}>
        <div className="rp-spinner" />
        <h2 style={{ margin: 0 }}>Exchanging Authorization Code...</h2>
        <p className="rp-muted" style={{ margin: 0 }}>
          Verifying CSRF state, PKCE S256 verifier, and ES256 JWKS signature from AegisID.
        </p>
      </div>
    </main>
  );
}

export default function App() {
  const profile = getActiveServiceProfile();
  const idpBaseUrl = getIdpBaseUrl();
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [session, setSession] = useState<RpSession | null>(() => readRpSession(profile.clientId));

  useEffect(() => {
    document.title = `${profile.name} (${profile.tenantSlug})`;
    document.documentElement.style.setProperty('--rp-brand', profile.brandColor);
    document.documentElement.style.setProperty('--rp-brand-soft', profile.brandBgSoft);
  }, [profile]);

  const handleStartLogin = async (promptConsent = false) => {
    const authorizeUrl = await buildAuthorizeRedirectUrl(idpBaseUrl, profile, { promptConsent });
    window.location.assign(authorizeUrl);
  };

  const handleLocalLogout = () => {
    clearRpSession(profile.clientId);
    setSession(null);
    window.history.replaceState({}, '', '/');
    setPathname('/');
  };

  const handleGlobalLogout = () => {
    clearRpSession(profile.clientId);
    setSession(null);
    window.location.assign(buildGlobalLogoutUrl(idpBaseUrl, profile));
  };

  if (pathname === '/callback') {
    return (
      <CallbackView
        idpBaseUrl={idpBaseUrl}
        profile={profile}
        onDone={(newSession) => {
          setSession(newSession);
          setPathname('/dashboard');
        }}
      />
    );
  }

  return (
    <div className="rp-app">
      <header className="rp-navbar">
        <div className="rp-navbar-inner">
          <div className="rp-brand">
            <span className="rp-brand-pill">{profile.shortName}</span>
            <div>
              <div className="rp-brand-title">{profile.name}</div>
              <div className="rp-brand-sub">
                Tenant: <code>{profile.tenantSlug}</code> · Port {profile.port}
              </div>
            </div>
          </div>

          <div className="rp-nav-actions">
            {session ? (
              <>
                <span className="rp-user-chip">{session.claims.email}</span>
                <button type="button" className="rp-btn rp-btn-sm" onClick={handleLocalLogout}>
                  Local RP Logout
                </button>
                <button type="button" className="rp-btn rp-btn-sm rp-btn-danger" onClick={handleGlobalLogout}>
                  Global SSO Logout
                </button>
              </>
            ) : (
              <button
                type="button"
                className="rp-btn rp-btn-primary"
                onClick={() => void handleStartLogin(false)}
              >
                Sign in with AegisID
              </button>
            )}
          </div>
        </div>
      </header>

      {!session ? (
        <main className="rp-center">
          <div className="rp-card rp-stack" style={{ maxWidth: '520px', width: '100%' }}>
            <div className="rp-badge-tenant">{profile.scopeBanner}</div>
            <div>
              <h1 style={{ margin: 0, fontSize: '24px' }}>{profile.name}</h1>
              <p className="rp-muted" style={{ margin: '6px 0 0' }}>
                {profile.tagline}
              </p>
            </div>

            <div className="rp-meta-box">
              <div>
                <strong>Client ID (aud):</strong> <code>{profile.clientId}</code>
              </div>
              <div>
                <strong>Tenant:</strong> <code>{profile.tenantSlug}</code>
              </div>
              <div>
                <strong>Callback URI:</strong> <code>{profile.redirectUri}</code>
              </div>
              <div>
                <strong>IdP Issuer:</strong> <code>{idpBaseUrl}/t/{profile.tenantSlug}</code>
              </div>
            </div>

            <div className="rp-stack" style={{ gap: '10px' }}>
              <button
                type="button"
                className="rp-btn rp-btn-primary rp-btn-block"
                onClick={() => void handleStartLogin(false)}
              >
                Sign in with AegisID (Passkey SSO)
              </button>
              <button
                type="button"
                className="rp-btn rp-btn-block"
                onClick={() => void handleStartLogin(true)}
              >
                Sign in &amp; Force Consent Screen
              </button>
            </div>

            <div className="rp-cross-links">
              <div className="rp-section-label">Other Demo Services</div>
              {profile.crossLinks.map((link) => (
                <a key={link.url} href={link.url} className="rp-cross-link">
                  <strong>{link.label}</strong>
                  <span>{link.hint}</span>
                </a>
              ))}
            </div>
          </div>
        </main>
      ) : (
        <main className="rp-dashboard">
          <section className="rp-stack">
            <div className="rp-card rp-stack">
              <div className="rp-badge-tenant">{profile.scopeBanner}</div>
              <div>
                <h1 style={{ margin: 0, fontSize: '22px' }}>Welcome, {session.claims.name}</h1>
                <p className="rp-muted" style={{ margin: '4px 0 0' }}>
                  Authenticated via AegisID OIDC Authorization Code + PKCE (S256) as{' '}
                  <strong>{session.claims.role}</strong>.
                </p>
              </div>
            </div>

            {profile.widgets.map((widget) => (
              <div key={widget.title} className="rp-card rp-stack">
                <h3 style={{ margin: 0, fontSize: '16px' }}>{widget.title}</h3>
                <div className="rp-widget-list">
                  {widget.items.map((item) => (
                    <div key={item.label} className="rp-widget-row">
                      <div>
                        <div style={{ fontWeight: 600 }}>{item.label}</div>
                        <div className="rp-muted" style={{ fontSize: '13px' }}>
                          {item.value}
                        </div>
                      </div>
                      {item.badge && <span className="rp-pill">{item.badge}</span>}
                    </div>
                  ))}
                </div>
              </div>
            ))}

            <div className="rp-card rp-stack">
              <div className="rp-section-label">Test SSO &amp; Tenant Isolation</div>
              <div className="rp-cross-links">
                {profile.crossLinks.map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    className={`rp-cross-link ${link.sameTenant ? 'rp-cross-link--same' : 'rp-cross-link--diff'}`}
                  >
                    <strong>{link.label}</strong>
                    <span>{link.hint}</span>
                  </a>
                ))}
              </div>
            </div>
          </section>

          <OidcInspectorPanel idpBaseUrl={idpBaseUrl} profile={profile} session={session} />
        </main>
      )}
    </div>
  );
}