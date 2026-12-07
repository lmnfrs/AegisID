import { useEffect, useState } from 'react';
import type { RpSession } from './oidc';
import { buildAuthorizeRedirectUrl, testCodeReplayAttack } from './oidc';
import type { ServiceProfile } from './serviceProfiles';

interface OidcInspectorPanelProps {
  idpBaseUrl: string;
  profile: ServiceProfile;
  session: RpSession;
}

function formatRemaining(expSeconds: number, nowSec: number): string {
  const diff = Math.max(0, expSeconds - nowSec);
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export default function OidcInspectorPanel({
  idpBaseUrl,
  profile,
  session,
}: OidcInspectorPanelProps) {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [replayResult, setReplayResult] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const handleCodeReplayDemo = async () => {
    setReplayResult('Sending replayed code + invalid verifier to /token...');
    const res = await testCodeReplayAttack(idpBaseUrl, profile, session.lastCode);
    setReplayResult(`HTTP ${res.status}: ${JSON.stringify(res.body)}`);
  };

  const handleBadRedirectDemo = async () => {
    const evilUrl = await buildAuthorizeRedirectUrl(idpBaseUrl, profile, {
      overrideRedirectUri: `${profile.origin}/evil-callback`,
    });
    window.location.assign(evilUrl);
  };

  const handleBadStateDemo = () => {
    window.location.assign(`${profile.origin}/callback?code=fake_code&state=tampered_csrf_state`);
  };

  const checkItems = [
    { label: 'PKCE S256 Verified', ok: session.checks.pkceS256 },
    { label: 'State CSRF Matched', ok: session.checks.stateMatched },
    { label: `JWKS Signature Valid (${session.checks.signingAlg})`, ok: session.checks.jwksSignatureValid },
    { label: 'Issuer & Audience Matched', ok: session.checks.issuerAndAudienceValid },
    { label: 'Nonce Matched', ok: session.checks.nonceMatched },
    { label: 'Tenant Claim Matched', ok: session.checks.tenantMatched },
  ];

  return (
    <aside className="rp-card rp-stack">
      <div>
        <div className="rp-section-label">OIDC Security Inspector</div>
        <h3 style={{ margin: '4px 0 0', fontSize: '17px' }}>Verified Token &amp; Claims</h3>
      </div>

      <ul className="rp-checks">
        {checkItems.map((item) => (
          <li key={item.label} className="rp-check-item">
            <span className="rp-check-badge">{item.ok ? '✓' : '✕'}</span>
            <span>{item.label}</span>
          </li>
        ))}
      </ul>

      <div className="rp-claims">
        <div className="rp-claim-row">
          <span>iss</span>
          <code>{session.claims.iss}</code>
        </div>
        <div className="rp-claim-row rp-claim-highlight">
          <span>aud (Client ID)</span>
          <code>{session.claims.aud}</code>
        </div>
        <div className="rp-claim-row rp-claim-highlight">
          <span>tenant</span>
          <code>{session.claims.tenant}</code>
        </div>
        <div className="rp-claim-row">
          <span>sub</span>
          <code>{session.claims.sub}</code>
        </div>
        <div className="rp-claim-row">
          <span>email</span>
          <code>{session.claims.email}</code>
        </div>
        <div className="rp-claim-row">
          <span>role</span>
          <code>{session.claims.role}</code>
        </div>
        <div className="rp-claim-row">
          <span>nonce</span>
          <code>{session.claims.nonce}</code>
        </div>
        <div className="rp-claim-row">
          <span>kid</span>
          <code>{session.checks.kid}</code>
        </div>
        <div className="rp-claim-row">
          <span>exp remaining</span>
          <code>{formatRemaining(session.claims.exp, nowSec)}</code>
        </div>
      </div>

      <div className="rp-stack" style={{ borderTop: '1px dashed var(--rp-border)', paddingTop: '12px' }}>
        <div className="rp-section-label">Security Demo Tools (TC-06)</div>
        <div className="rp-btn-row">
          <button type="button" className="rp-btn rp-btn-sm" onClick={() => void handleCodeReplayDemo()}>
            Replay Code / Bad PKCE
          </button>
          <button type="button" className="rp-btn rp-btn-sm" onClick={() => void handleBadRedirectDemo()}>
            Evil redirect_uri
          </button>
          <button type="button" className="rp-btn rp-btn-sm" onClick={handleBadStateDemo}>
            Tampered state (CSRF)
          </button>
        </div>

        {replayResult && <div className="rp-mono-box">{replayResult}</div>}
      </div>
    </aside>
  );
}