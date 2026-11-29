import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Alert, Button, Card, FormField, Input, Select } from '../../components/ui';
import { loadTenants } from '../../lib/tenants';
import type { Tenant } from '../../lib/tenants';
import Turnstile from '../../components/Turnstile';
import type { TurnstileHandle } from '../../components/Turnstile';
import { TURNSTILE_BOT_CHECK_FAILED, TURNSTILE_LOAD_ERROR } from '../../lib/turnstile';

type UserRow = { id: string; username: string };
type UsersBody = { ok?: boolean; error?: string; users?: UserRow[] };

type IssuedToken = { token: string; expiresAt: number; username: string };
type IssueBody = {
  ok?: boolean;
  error?: string;
  token?: string;
  expiresAt?: number;
  username?: string;
  userId?: string;
};

type EnrollBody = { ok?: boolean; error?: string; otpauth?: string; secret?: string };
type OkBody = { ok?: boolean; error?: string };

type TotpEnrollment = { otpauth: string; secret: string };
type StepResult = { kind: 'success' | 'error'; message: string };
type Outcome<T> = { ok: true; body: T } | { ok: false; status: number; message: string };
// Which request is in flight. Every action button is disabled while any request runs.
type Busy = 'users' | 'issue' | 'totp-enroll' | 'totp-confirm' | 'email-send' | 'email-verify' | null;

const TOKEN_EXPIRED_MESSAGE = 'Token missing or expired: issue a new token';
const ALREADY_ENROLLED_MESSAGE = 'TOTP is already enrolled for this user.';

// POST JSON and never throws: network failures and 401s come back as a failed Outcome.
async function postJson<T extends OkBody>(
  url: string,
  payload: unknown,
  bearer?: string,
  extraHeaders?: Record<string, string>,
): Promise<Outcome<T>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...extraHeaders };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload) });
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'request did not complete';
    return { ok: false, status: 0, message: `Network error: ${detail}` };
  }
  if (res.status === 401) return { ok: false, status: 401, message: TOKEN_EXPIRED_MESSAGE };
  const body = (await res.json().catch(() => ({}))) as T;
  if (!res.ok || !body.ok) {
    return { ok: false, status: res.status, message: body.error ?? `HTTP ${res.status}` };
  }
  return { ok: true, body };
}

export function DevRecoverySetup() {
  const [slug, setSlug] = useState('');
  const [tenants, setTenants] = useState<Tenant[] | null>(null);
  const [tenantsLoading, setTenantsLoading] = useState(false);
  const [tenantsError, setTenantsError] = useState<string | null>(null);
  // null means the user list is hidden until the user asks for it.
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userId, setUserId] = useState('');
  const [issued, setIssued] = useState<IssuedToken | null>(null);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);

  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpResult, setTotpResult] = useState<StepResult | null>(null);

  const [email, setEmail] = useState('');
  const [emailResult, setEmailResult] = useState<StepResult | null>(null);
  const [emailToken, setEmailToken] = useState('');
  const [verifyResult, setVerifyResult] = useState<StepResult | null>(null);
  // Turnstile token for the email verify request. Single use, so it is cleared after every request.
  const [verifyToken, setVerifyToken] = useState<string | null>(null);
  const verifyWidget = useRef<TurnstileHandle>(null);

  const mounted = useRef(false);
  // Incremented whenever the tenant or user changes, so responses for a previous selection are ignored.
  const requestSeq = useRef(0);

  useEffect(() => {
    // Tracks mount state so async work doesn't set state after unmount.
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Runs on focus/pointer down of the tenant Select, not on page load.
  function ensureTenants() {
    if (tenants !== null || tenantsLoading) return;
    setTenantsLoading(true);
    setTenantsError(null);
    loadTenants()
      .then((list) => {
        if (mounted.current) setTenants(list);
      })
      .catch((err: unknown) => {
        if (mounted.current) setTenantsError(err instanceof Error ? err.message : 'Request failed');
      })
      .finally(() => {
        if (mounted.current) setTenantsLoading(false);
      });
  }

  // Drops any in-flight request and clears the busy flag.
  function invalidate() {
    requestSeq.current += 1;
    setBusy(null);
  }

  function resetSteps() {
    setEnrollment(null);
    setTotpCode('');
    setTotpResult(null);
    setEmailResult(null);
    setEmailToken('');
    setVerifyResult(null);
  }

  function clearIssued() {
    setIssued(null);
    setIssueError(null);
    resetSteps();
  }

  function changeTenant(next: string) {
    invalidate();
    setSlug(next);
    setUsers(null);
    setUsersError(null);
    setUserId('');
    clearIssued();
  }

  function changeUser(next: string) {
    invalidate();
    setUserId(next);
    clearIssued();
  }

  async function loadUsers() {
    invalidate();
    const seq = requestSeq.current;
    setBusy('users');
    setUsersError(null);
    setUsers(null);
    setUserId('');
    clearIssued();
    try {
      const res = await fetch(`/api/v1/dev/tenants/${encodeURIComponent(slug)}/users`);
      const body = (await res.json().catch(() => ({}))) as UsersBody;
      if (!res.ok || !Array.isArray(body.users)) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      if (mounted.current && seq === requestSeq.current) setUsers(body.users);
    } catch (err) {
      if (mounted.current && seq === requestSeq.current) {
        setUsersError(err instanceof Error ? err.message : 'Request failed');
      }
    } finally {
      if (mounted.current && seq === requestSeq.current) setBusy(null);
    }
  }

  async function issueToken() {
    const seq = requestSeq.current;
    setBusy('issue');
    setIssueError(null);
    clearIssued();
    const out = await postJson<IssueBody>('/api/v1/dev/token', { slug, userId });
    if (!mounted.current || seq !== requestSeq.current) return;
    setBusy(null);
    if (!out.ok) {
      setIssueError(out.message);
      return;
    }
    const { body } = out;
    if (
      typeof body.token !== 'string' ||
      typeof body.expiresAt !== 'number' ||
      typeof body.username !== 'string'
    ) {
      setIssueError('Unexpected response from token issuer');
      return;
    }
    setIssued({ token: body.token, expiresAt: body.expiresAt, username: body.username });
  }

  async function startEnrollment() {
    if (!issued) return;
    const seq = requestSeq.current;
    const { token } = issued;
    setBusy('totp-enroll');
    setTotpResult(null);
    setEnrollment(null);
    setTotpCode('');
    const out = await postJson<EnrollBody>(`/t/${encodeURIComponent(slug)}/api/v1/totp/enroll`, {}, token);
    if (!mounted.current || seq !== requestSeq.current) return;
    setBusy(null);
    if (!out.ok) {
      setTotpResult({
        kind: 'error',
        message: out.status === 409 ? ALREADY_ENROLLED_MESSAGE : out.message,
      });
      return;
    }
    const { otpauth, secret } = out.body;
    if (typeof otpauth !== 'string' || typeof secret !== 'string') {
      setTotpResult({ kind: 'error', message: 'Unexpected response from TOTP enrollment' });
      return;
    }
    setEnrollment({ otpauth, secret });
  }

  async function confirmTotp() {
    if (!issued) return;
    const seq = requestSeq.current;
    const { token } = issued;
    setBusy('totp-confirm');
    setTotpResult(null);
    const out = await postJson<OkBody>(
      `/t/${encodeURIComponent(slug)}/api/v1/totp/confirm`,
      { code: totpCode },
      token,
    );
    if (!mounted.current || seq !== requestSeq.current) return;
    setBusy(null);
    if (!out.ok) {
      setTotpResult({
        kind: 'error',
        message: out.status === 409 ? ALREADY_ENROLLED_MESSAGE : out.message,
      });
      return;
    }
    setEnrollment(null);
    setTotpCode('');
    setTotpResult({ kind: 'success', message: 'TOTP enrolled for this user.' });
  }

  async function sendEmailLink() {
    if (!issued) return;
    const seq = requestSeq.current;
    const { token } = issued;
    const address = email.trim();
    setBusy('email-send');
    setEmailResult(null);
    const out = await postJson<OkBody>(
      `/t/${encodeURIComponent(slug)}/api/v1/email`,
      { email: address },
      token,
    );
    if (!mounted.current || seq !== requestSeq.current) return;
    setBusy(null);
    if (!out.ok) {
      setEmailResult({ kind: 'error', message: out.message });
      return;
    }
    setEmailResult({
      kind: 'success',
      message: `Verification email sent to ${address}. Open the link and paste the token= value below.`,
    });
  }

  function onVerifyWidgetError() {
    setVerifyResult({ kind: 'error', message: TURNSTILE_LOAD_ERROR });
  }

  async function verifyEmail() {
    if (!issued || !verifyToken) return;
    const seq = requestSeq.current;
    const { token } = issued;
    const turnstileToken = verifyToken;
    setBusy('email-verify');
    setVerifyResult(null);
    const out = await postJson<OkBody>(
      `/t/${encodeURIComponent(slug)}/api/v1/email/verify`,
      { token: emailToken.trim() },
      token,
      { 'cf-turnstile-response': turnstileToken },
    );
    // Tokens are single use: reset the widget and forget the token once the request completes.
    verifyWidget.current?.reset();
    setVerifyToken(null);
    if (!mounted.current || seq !== requestSeq.current) return;
    setBusy(null);
    if (!out.ok) {
      setVerifyResult({
        kind: 'error',
        message: out.status === 403 ? TURNSTILE_BOT_CHECK_FAILED : out.message,
      });
      return;
    }
    setEmailToken('');
    setVerifyResult({ kind: 'success', message: 'Email verified for this user.' });
  }

  const codeValid = /^\d{6}$/.test(totpCode);
  const emailValid = email.trim().length > 0;
  const tokenValid = emailToken.trim().length > 0;
  const idle = busy === null;
  const canAct = issued !== null && idle;
  const tenantPath = slug ? `/t/${slug}` : '/t/{slug}';

  return (
    <div>
      <Alert variant="warning" title="Dev only">
        This page issues dashboard tokens without authentication (<code>/api/v1/dev/token</code>) and calls the
        recovery routes with them. Never use it on a public origin.
      </Alert>

      <Card
        title="Dashboard token"
        desc="Issues a token for a user via /api/v1/dev/token. The token is kept in this page only and is not stored."
      >
        <FormField label="Tenant slug">
          {(fieldProps) => (
            <Select
              {...fieldProps}
              value={slug}
              onChange={(e) => changeTenant(e.target.value)}
              onFocus={ensureTenants}
              onPointerDown={ensureTenants}
              disabled={tenants?.length === 0}
            >
              <option value="">Choose tenant…</option>
              {tenantsLoading && <option disabled>Loading…</option>}
              {(tenants ?? []).map((tenant) => (
                <option key={tenant.id} value={tenant.slug}>
                  {`${tenant.slug} — ${tenant.name}`}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        {tenantsError && (
          <Alert variant="error" title="Could not load tenants">
            {tenantsError}
          </Alert>
        )}
        {tenants?.length === 0 && (
          <Alert variant="info" title="No tenants yet">
            Create one on the <Link to="/dev/tenants">tenants page</Link> first.
          </Alert>
        )}
        <Button variant="secondary" isLoading={busy === 'users'} disabled={!slug || !idle} onClick={loadUsers}>
          Load users
        </Button>
        {usersError && (
          <Alert variant="error" title="Could not load users">
            {usersError}
          </Alert>
        )}
        {users?.length === 0 && (
          <Alert variant="info" title="No users yet">
            This tenant has no users. Register one on the <Link to="/dev/webauthn">passkey test</Link> page.
          </Alert>
        )}
        {users !== null && users.length > 0 && (
          <FormField label="User">
            {(fieldProps) => (
              <Select {...fieldProps} value={userId} onChange={(e) => changeUser(e.target.value)} disabled={!idle}>
                <option value="">Choose user…</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {`${user.username} — ${user.id}`}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        )}
        {users !== null && users.length > 0 && (
          <Button variant="primary" isLoading={busy === 'issue'} disabled={!userId || !idle} onClick={issueToken}>
            Issue token
          </Button>
        )}
        {issueError && (
          <Alert variant="error" title="Could not issue token">
            {issueError}
          </Alert>
        )}
        {issued && (
          <Alert variant="success" title="Token issued">
            For <strong>{issued.username}</strong>, expires {new Date(issued.expiresAt).toLocaleString()}.
          </Alert>
        )}
        {!issued && (
          <p className="card__desc">Issue a token before running the TOTP and email steps below.</p>
        )}
      </Card>

      <Card
        title="TOTP enrollment"
        desc="POST /t/{slug}/api/v1/totp/enroll, then POST /t/{slug}/api/v1/totp/confirm with a code from the app."
      >
        <Button variant="primary" isLoading={busy === 'totp-enroll'} disabled={!canAct} onClick={startEnrollment}>
          Start TOTP enrollment
        </Button>
        {enrollment && (
          <>
            <div
              style={{
                background: '#ffffff',
                padding: '12px',
                borderRadius: 'var(--radius)',
                border: '1px solid var(--border)',
                display: 'inline-flex',
              }}
            >
              <QRCodeSVG value={enrollment.otpauth} size={148} level="M" />
            </div>
            <p>
              <strong>Secret (base32):</strong> <code style={{ fontFamily: 'var(--mono)' }}>{enrollment.secret}</code>
            </p>
            <FormField label="6-digit code" hint="From the authenticator app.">
              {(fieldProps) => (
                <Input
                  {...fieldProps}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  disabled={!idle}
                />
              )}
            </FormField>
            <Button
              variant="primary"
              isLoading={busy === 'totp-confirm'}
              disabled={!codeValid || !idle}
              onClick={confirmTotp}
            >
              Confirm
            </Button>
          </>
        )}
        {totpResult && (
          <Alert variant={totpResult.kind === 'success' ? 'success' : 'error'} title={totpResult.kind === 'success' ? 'TOTP enrolled' : 'TOTP failed'}>
            {totpResult.message}
          </Alert>
        )}
      </Card>

      <Card
        title="Email verification"
        desc="POST /t/{slug}/api/v1/email sends the link, then POST /t/{slug}/api/v1/email/verify consumes the token."
      >
        <Alert variant="info" title="A real email is sent">
          The link in the message ends in <code>{`${tenantPath}/verify-email#token=XXXX`}</code>. There is no SPA page
          for it, so copy only the value after <code>token=</code> and paste it into the field below.
        </Alert>
        <FormField label="Email address">
          {(fieldProps) => (
            <Input
              {...fieldProps}
              type="email"
              placeholder="recipient@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={!idle}
            />
          )}
        </FormField>
        <Button
          variant="primary"
          isLoading={busy === 'email-send'}
          disabled={!canAct || !emailValid}
          onClick={sendEmailLink}
        >
          Send verification link
        </Button>
        {emailResult && (
          <Alert variant={emailResult.kind === 'success' ? 'success' : 'error'} title={emailResult.kind === 'success' ? 'Link sent' : 'Could not send link'}>
            {emailResult.message}
          </Alert>
        )}
        <FormField label="Token" hint="The value after token= in the link.">
          {(fieldProps) => (
            <Input
              {...fieldProps}
              value={emailToken}
              onChange={(e) => setEmailToken(e.target.value)}
              style={{ fontFamily: 'var(--mono)' }}
              disabled={!idle}
            />
          )}
        </FormField>
        <Turnstile
          ref={verifyWidget}
          action="email_verify"
          onToken={(token) => setVerifyToken(token)}
          onError={onVerifyWidgetError}
          onExpired={() => setVerifyToken(null)}
        />
        <Button
          variant="primary"
          isLoading={busy === 'email-verify'}
          disabled={!canAct || !tokenValid || !verifyToken}
          onClick={verifyEmail}
        >
          Verify email
        </Button>
        {verifyResult && (
          <Alert variant={verifyResult.kind === 'success' ? 'success' : 'error'} title={verifyResult.kind === 'success' ? 'Email verified' : 'Verification failed'}>
            {verifyResult.message}
          </Alert>
        )}
      </Card>
    </div>
  );
}
