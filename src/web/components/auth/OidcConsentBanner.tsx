import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Spinner } from '../ui';
import {
  findMockClient,
  findMockClientById,
  findMockTenant,
} from '../../lib/mockOidcData';
import {
  clearMockSsoSession,
  isRecoverySessionActive,
  readMockSsoSession,
  recordClientConsent,
  savePendingAuthorizeUrl,
  setRecoverySessionLock,
} from '../../lib/mockSession';
import type { MockSsoSession } from '../../lib/mockSession';

type AuthorizeViewState =
  | 'checking_session'
  | 'recovery_blocked'
  | 'invalid_request'
  | 'tenant_mismatch'
  | 'consent'
  | 'approving'
  | 'approved_preview'
  | 'denied';

interface ScopeDescriptor {
  id: string;
  label: string;
  description: string;
}

const SCOPE_MAP: Record<string, ScopeDescriptor> = {
  openid: {
    id: 'openid',
    label: 'Identity Verification (openid)',
    description: 'Verify your unique account identifier across this organization.',
  },
  profile: {
    id: 'profile',
    label: 'Basic Profile (profile)',
    description: 'Access your display name and assigned organization role.',
  },
  email: {
    id: 'email',
    label: 'Email Address (email)',
    description: 'View the verified email address associated with your account.',
  },
};

function parseScopes(rawScope: string): ScopeDescriptor[] {
  const tokens = rawScope
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const unique = Array.from(new Set(tokens.length > 0 ? tokens : ['openid', 'profile', 'email']));
  return unique.map(
    (scope) =>
      SCOPE_MAP[scope] ?? {
        id: scope,
        label: scope,
        description: `Access requested scope "${scope}".`,
      },
  );
}

export default function OidcConsentBanner() {
  const navigate = useNavigate();
  const { slug } = useParams();
  const [searchParams] = useSearchParams();

  const hasExplicitOidcQuery = searchParams.has('client_id');
  const rawClientId = searchParams.get('client_id') || 'hust-sis-web';
  const fallbackClient = findMockClientById(rawClientId);
  const effectiveTenantSlug =
    slug || searchParams.get('tenant') || fallbackClient?.tenantSlug || 'hust-soict';

  const tenant = findMockTenant(effectiveTenantSlug);
  const client = findMockClient(effectiveTenantSlug, rawClientId);

  const appName = client?.name ?? rawClientId;
  const redirectUri = searchParams.get('redirect_uri') || client?.redirectUris[0] || '';
  const stateParam = searchParams.get('state') || '';
  const nonceParam = searchParams.get('nonce') || '';
  const scopeRaw = searchParams.get('scope') || 'openid profile email';
  const codeChallenge = searchParams.get('code_challenge') || '';
  const codeChallengeMethod = searchParams.get('code_challenge_method') || 'S256';
  const promptParam = searchParams.get('prompt') || '';
  const requestedScopes = parseScopes(scopeRaw);

  let destinationHost = redirectUri;
  try {
    destinationHost = new URL(redirectUri).host;
  } catch {
    // keep fallback string
  }

  const [viewState, setViewState] = useState<AuthorizeViewState>('checking_session');
  const [session, setSession] = useState<MockSsoSession | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [previewRedirectUrl, setPreviewRedirectUrl] = useState<string | null>(null);
  const [enableSilentSso, setEnableSilentSso] = useState(true);

  const issueCodeAndRedirect = useCallback(
    async (activeSession: MockSsoSession, silentPreference: boolean) => {
      setViewState('approving');
      setIssueError(null);

      try {
        recordClientConsent(rawClientId, silentPreference);

        const res = await fetch(`/t/${effectiveTenantSlug}/api/v1/mock-oidc/code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: rawClientId,
            redirectUri,
            scope: scopeRaw,
            codeChallenge: codeChallenge || 'standalone-demo-challenge',
            codeChallengeMethod: 'S256',
            nonce: nonceParam || 'standalone-demo-nonce',
            user: {
              sub: activeSession.userId,
              name: activeSession.name,
              email: activeSession.email,
              role: activeSession.role,
              tenant: activeSession.tenantSlug,
            },
          }),
        });

        const data = (await res.json().catch(() => null)) as {
          code?: string;
          error_description?: string;
          error?: string;
        } | null;

        if (!res.ok || !data?.code) {
          throw new Error(
            data?.error_description || data?.error || 'Could not issue authorization code.',
          );
        }

        const target = new URL(redirectUri);
        target.searchParams.set('code', data.code);
        if (stateParam) target.searchParams.set('state', stateParam);

        if (hasExplicitOidcQuery) {
          window.location.assign(target.toString());
          return;
        }

        setPreviewRedirectUrl(target.toString());
        setViewState('approved_preview');
      } catch (err: unknown) {
        setIssueError(err instanceof Error ? err.message : 'Authorization failed.');
        setViewState('consent');
      }
    },
    [
      codeChallenge,
      effectiveTenantSlug,
      hasExplicitOidcQuery,
      nonceParam,
      rawClientId,
      redirectUri,
      scopeRaw,
      stateParam,
    ],
  );

  const evaluateSession = useCallback(() => {
    if (isRecoverySessionActive()) {
      setViewState('recovery_blocked');
      return;
    }

    if (!tenant) {
      setValidationError(`Unknown tenant "${effectiveTenantSlug}".`);
      setViewState('invalid_request');
      return;
    }

    if (!client) {
      setValidationError(
        `Client "${rawClientId}" is not registered under organization "${tenant.slug}".`,
      );
      setViewState('invalid_request');
      return;
    }

    if (hasExplicitOidcQuery) {
      if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
        setValidationError(
          `redirect_uri "${redirectUri || '(empty)'}" does not match the registered exact callback URI for "${client.clientId}".`,
        );
        setViewState('invalid_request');
        return;
      }
      if (!codeChallenge || codeChallengeMethod !== 'S256') {
        setValidationError('PKCE with code_challenge_method=S256 is required.');
        setViewState('invalid_request');
        return;
      }
    }

    const currentSession = readMockSsoSession();
    if (!currentSession) {
      const queryString = searchParams.toString();
      const targetAuthorizeUrl = `/t/${effectiveTenantSlug}/authorize${queryString ? `?${queryString}` : ''}`;
      savePendingAuthorizeUrl(targetAuthorizeUrl);
      navigate(`/t/${effectiveTenantSlug}/login`, {
        replace: true,
        state: { returnToAuthorize: true },
      });
      return;
    }

    setSession(currentSession);

    if (currentSession.tenantSlug !== effectiveTenantSlug) {
      setViewState('tenant_mismatch');
      return;
    }

    const hasPriorSameTenantConsent =
      currentSession.consentedClients.length > 0 && currentSession.silentSsoEnabled;
    if (hasExplicitOidcQuery && hasPriorSameTenantConsent && promptParam !== 'consent') {
      void issueCodeAndRedirect(currentSession, true);
      return;
    }

    setViewState('consent');
  }, [
    client,
    codeChallenge,
    codeChallengeMethod,
    effectiveTenantSlug,
    hasExplicitOidcQuery,
    issueCodeAndRedirect,
    navigate,
    promptParam,
    rawClientId,
    redirectUri,
    searchParams,
    tenant,
  ]);

  useEffect(() => {
    const timerId = window.setTimeout(evaluateSession, 350);
    return () => window.clearTimeout(timerId);
  }, [evaluateSession]);

  const handleSwitchAccount = () => {
    const previousTenant = session?.tenantSlug;
    clearMockSsoSession();
    const queryString = searchParams.toString();
    const targetAuthorizeUrl = `/t/${effectiveTenantSlug}/authorize${queryString ? `?${queryString}` : ''}`;
    savePendingAuthorizeUrl(targetAuthorizeUrl);
    navigate(`/t/${effectiveTenantSlug}/login`, {
      replace: true,
      state: {
        returnToAuthorize: true,
        tenantMismatchMessage:
          previousTenant && previousTenant !== effectiveTenantSlug
            ? `Signed out of "${previousTenant}". Sign in with a "${effectiveTenantSlug}" account to continue.`
            : undefined,
      },
    });
  };

  const handleDeny = () => {
    if (hasExplicitOidcQuery && client && client.redirectUris.includes(redirectUri)) {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'access_denied');
      target.searchParams.set('error_description', 'User denied the authorization request');
      if (stateParam) target.searchParams.set('state', stateParam);
      window.location.assign(target.toString());
      return;
    }
    setViewState('denied');
  };

  const handleDenyTenantMismatch = () => {
    if (hasExplicitOidcQuery && client && client.redirectUris.includes(redirectUri)) {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'tenant_mismatch');
      target.searchParams.set(
        'error_description',
        `Active session belongs to "${session?.tenantSlug}", not "${effectiveTenantSlug}"`,
      );
      if (stateParam) target.searchParams.set('state', stateParam);
      window.location.assign(target.toString());
      return;
    }
    navigate(`/t/${effectiveTenantSlug}/login`, { replace: true });
  };

  if (viewState === 'checking_session' || viewState === 'approving') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="stack"
        style={{ alignItems: 'center', textAlign: 'center', padding: 'var(--space-6) 0' }}
      >
        <Spinner size="lg" />
        <div>
          <div style={{ fontWeight: 600 }}>
            {viewState === 'approving'
              ? `Authorizing ${appName} via SSO...`
              : 'Checking active SSO session...'}
          </div>
          <div style={{ fontSize: '13px', color: 'var(--fg-muted)', marginTop: 'var(--space-1)' }}>
            {viewState === 'approving'
              ? 'Issuing single-use authorization code and redirecting back.'
              : `Verifying organization scope (${effectiveTenantSlug}).`}
          </div>
        </div>
      </div>
    );
  }

  if (viewState === 'recovery_blocked') {
    return (
      <div className="stack">
        <Alert variant="warning" title="Recovery session isolation enforced">
          Your current session is restricted to account recovery. OIDC authorization and SSO access to{' '}
          <b>{appName}</b> are blocked until you register a new Passkey and sign in again.
        </Alert>

        <Button
          type="button"
          variant="primary"
          isBlock
          onClick={() => navigate('/recovery', { replace: true })}
        >
          Return to Account Recovery
        </Button>

        <Button
          type="button"
          variant="secondary"
          isBlock
          onClick={() => {
            setRecoverySessionLock(false);
            setViewState('checking_session');
            window.setTimeout(evaluateSession, 200);
          }}
        >
          [Dev] Clear Mock Recovery Lock
        </Button>
      </div>
    );
  }

  if (viewState === 'invalid_request') {
    return (
      <div className="stack">
        <Alert variant="error" title="Invalid OIDC authorization request">
          {validationError}
        </Alert>
        <p style={{ fontSize: '13px', color: 'var(--fg-muted)', margin: 0, textAlign: 'center' }}>
          For security, AegisID refuses to redirect to an unregistered or mismatched callback URI.
        </p>
        <div style={{ textAlign: 'center', fontSize: '14px' }}>
          <Link to="/" style={{ color: 'var(--accent)', fontWeight: 600 }}>
            Back to AegisID Home
          </Link>
        </div>
      </div>
    );
  }

  if (viewState === 'tenant_mismatch' && session) {
    return (
      <div className="stack">
        <Alert variant="error" title="Cross-tenant access blocked">
          You are currently signed in as <b>{session.email}</b> under organization{' '}
          <code>{session.tenantSlug}</code>. That session cannot authorize <b>{appName}</b> belonging to{' '}
          <code>{effectiveTenantSlug}</code>.
        </Alert>

        <Button type="button" variant="primary" isBlock onClick={handleSwitchAccount}>
          Sign in with a {effectiveTenantSlug} account
        </Button>

        <Button type="button" variant="secondary" isBlock onClick={handleDenyTenantMismatch}>
          Cancel &amp; return to {appName}
        </Button>
      </div>
    );
  }

  if (viewState === 'approved_preview') {
    return (
      <div className="stack">
        <Alert variant="success" title="Authorization approved">
          Single-use authorization code issued for <b>{appName}</b>.
        </Alert>

        <div
          style={{
            padding: 'var(--space-3)',
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            background: 'var(--bg)',
            fontSize: '12px',
            fontFamily: 'var(--mono)',
            wordBreak: 'break-all',
            color: 'var(--fg-muted)',
          }}
        >
          {previewRedirectUrl}
        </div>

        <Button type="button" variant="secondary" isBlock onClick={() => setViewState('consent')}>
          Back to consent screen
        </Button>
      </div>
    );
  }

  if (viewState === 'denied') {
    return (
      <div className="stack">
        <Alert variant="warning" title="Authorization cancelled">
          You chose not to share your account information with <b>{appName}</b>. No authorization code was issued.
        </Alert>
        <Button type="button" variant="secondary" isBlock onClick={() => setViewState('consent')}>
          Review request again
        </Button>
      </div>
    );
  }

  return (
    <div className="stack">
      {issueError && (
        <Alert variant="error" title="Authorization failed">
          {issueError}
        </Alert>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 'var(--space-3)',
          padding: 'var(--space-3)',
          borderRadius: 'var(--radius)',
          background: 'var(--bg)',
          border: '1px solid var(--border)',
        }}
      >
        <div
          style={{
            padding: '6px 10px',
            borderRadius: 'var(--radius)',
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            fontSize: '13px',
            fontWeight: 700,
          }}
        >
          AegisID
        </div>
        <span aria-hidden="true" style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '18px' }}>
          →
        </span>
        <div
          style={{
            padding: '6px 10px',
            borderRadius: 'var(--radius)',
            background: client?.brandColor ?? 'var(--accent)',
            color: '#ffffff',
            fontSize: '13px',
            fontWeight: 700,
          }}
        >
          {appName}
        </div>
      </div>

      <div style={{ textAlign: 'center' }}>
        <h3 style={{ fontSize: '17px' }}>{appName} wants to access your account</h3>
        {session && (
          <p style={{ color: 'var(--fg-muted)', fontSize: '13px', margin: 'var(--space-1) 0 0' }}>
            Signed in as <strong style={{ color: 'var(--fg)' }}>{session.email}</strong> (
            <code style={{ fontFamily: 'var(--mono)' }}>{session.tenantSlug}</code>)
          </p>
        )}
      </div>

      <div
        style={{
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          background: 'var(--bg)',
          padding: 'var(--space-4)',
        }}
      >
        <div
          style={{
            fontSize: '12px',
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            color: 'var(--fg-muted)',
            marginBottom: 'var(--space-3)',
          }}
        >
          Permissions requested
        </div>

        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-3)',
          }}
        >
          {requestedScopes.map((scope) => (
            <li
              key={scope.id}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 'var(--space-3)',
                textAlign: 'left',
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: '20px',
                  height: '20px',
                  borderRadius: '50%',
                  background: 'var(--info-bg)',
                  color: 'var(--info)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '12px',
                  fontWeight: 700,
                  flexShrink: 0,
                  marginTop: '2px',
                }}
              >
                ✓
              </span>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 600 }}>{scope.label}</div>
                <div style={{ fontSize: '13px', color: 'var(--fg-muted)' }}>{scope.description}</div>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-2)',
          fontSize: '13px',
          color: 'var(--fg-muted)',
          cursor: 'pointer',
        }}
      >
        <input
          type="checkbox"
          checked={enableSilentSso}
          onChange={(e) => setEnableSilentSso(e.target.checked)}
        />
        <span>Auto-approve other trusted apps in {effectiveTenantSlug} during this SSO session</span>
      </label>

      <div
        style={{
          fontSize: '12px',
          color: 'var(--fg-muted)',
          textAlign: 'center',
        }}
      >
        Once approved, you will return to <strong style={{ color: 'var(--fg)' }}>{destinationHost}</strong>.
      </div>

      <div className="stack" style={{ gap: 'var(--space-2)' }}>
        <Button
          type="button"
          variant="primary"
          isBlock
          onClick={() => {
            if (session) {
              void issueCodeAndRedirect(session, enableSilentSso);
            }
          }}
        >
          Allow
        </Button>

        <Button type="button" variant="secondary" isBlock onClick={handleDeny}>
          Cancel
        </Button>
      </div>

      <div style={{ textAlign: 'center', fontSize: '13px' }}>
        <button
          type="button"
          onClick={handleSwitchAccount}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--accent)',
            cursor: 'pointer',
            fontWeight: 600,
            fontSize: '13px',
            padding: 0,
          }}
        >
          Use a different account
        </button>
      </div>
    </div>
  );
}