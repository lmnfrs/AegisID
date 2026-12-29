import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Alert, Button, Card, FormField, Input, Select } from '../../components/ui';
import { loadTenants } from '../../lib/tenants';
import type { Tenant } from '../../lib/tenants';
import Turnstile from '../../components/Turnstile';
import type { TurnstileHandle } from '../../components/Turnstile';
import { TURNSTILE_BOT_CHECK_FAILED, TURNSTILE_LOAD_ERROR } from '../../lib/turnstile';

type EnrollBody = { ok?: boolean; error?: string; attemptId?: string; otpauth?: string; secret?: string };
type OkBody = { ok?: boolean; error?: string };

type TotpEnrollment = { attemptId: string; otpauth: string; secret: string };
type StepResult = { kind: 'success' | 'error'; message: string };
type Outcome<T> = { ok: true; body: T } | { ok: false; status: number; message: string };
// Which request is in flight. Every action button is disabled while any request runs.
type Busy = 'totp-enroll' | 'totp-confirm' | 'email-send' | 'email-verify' | null;

const NOT_SIGNED_IN_MESSAGE = 'Not signed in to this tenant: sign in at /t/{slug}/login, then retry.';
const STALE_ATTEMPT_MESSAGE = 'This TOTP setup attempt expired or was replaced. Start a new enrollment.';

// POST JSON and never throws: network failures and 401s come back as a failed Outcome.
// The session cookie is sent with the request; a 401 means there is no session for this tenant.
async function postJson<T extends OkBody>(
  url: string,
  payload: unknown,
  extraHeaders?: Record<string, string>,
): Promise<Outcome<T>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...extraHeaders };
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      credentials: 'same-origin',
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'request did not complete';
    return { ok: false, status: 0, message: `Network error: ${detail}` };
  }
  if (res.status === 401) return { ok: false, status: 401, message: NOT_SIGNED_IN_MESSAGE };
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
  // Incremented whenever the tenant changes, so responses for a previous selection are ignored.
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

  function changeTenant(next: string) {
    invalidate();
    setSlug(next);
    resetSteps();
  }

  async function startEnrollment() {
    if (!slug.trim()) return;
    const seq = requestSeq.current;
    setBusy('totp-enroll');
    setTotpResult(null);
    setEnrollment(null);
    setTotpCode('');
    const out = await postJson<EnrollBody>(`/t/${encodeURIComponent(slug)}/api/v1/dash/totp/enroll`, {});
    if (!mounted.current || seq !== requestSeq.current) return;
    setBusy(null);
    if (!out.ok) {
      setTotpResult({ kind: 'error', message: out.message });
      return;
    }
    const { attemptId, otpauth, secret } = out.body;
    if (typeof attemptId !== 'string' || typeof otpauth !== 'string' || typeof secret !== 'string') {
      setTotpResult({ kind: 'error', message: 'Unexpected response from TOTP enrollment' });
      return;
    }
    setEnrollment({ attemptId, otpauth, secret });
  }

  async function confirmTotp() {
    if (!slug.trim()) return;
    const seq = requestSeq.current;
    setBusy('totp-confirm');
    setTotpResult(null);
    const out = await postJson<OkBody>(`/t/${encodeURIComponent(slug)}/api/v1/dash/totp/confirm`, {
      attemptId: enrollment?.attemptId,
      code: totpCode,
    });
    if (!mounted.current || seq !== requestSeq.current) return;
    setBusy(null);
    if (!out.ok) {
      setTotpResult({
        kind: 'error',
        message: out.status === 409 ? STALE_ATTEMPT_MESSAGE : out.message,
      });
      return;
    }
    setEnrollment(null);
    setTotpCode('');
    setTotpResult({ kind: 'success', message: 'TOTP enrolled for this user.' });
  }

  async function sendEmailLink() {
    if (!slug.trim()) return;
    const seq = requestSeq.current;
    const address = email.trim();
    setBusy('email-send');
    setEmailResult(null);
    const out = await postJson<OkBody>(`/t/${encodeURIComponent(slug)}/api/v1/dash/email`, { email: address });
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
    if (!slug.trim() || !verifyToken) return;
    const seq = requestSeq.current;
    const turnstileToken = verifyToken;
    setBusy('email-verify');
    setVerifyResult(null);
    const out = await postJson<OkBody>(
      `/t/${encodeURIComponent(slug)}/api/v1/email/verify`,
      { token: emailToken.trim() },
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
  const slugValid = slug.trim().length > 0;
  const canAct = slugValid && idle;
  const tenantPath = slug ? `/t/${slug}` : '/t/{slug}';

  return (
    <div>
      <Alert variant="warning" title="Dev only">
        This page calls the recovery routes as the user you are signed in to in the selected tenant, using your
        session cookie. Never use it on a public origin.
      </Alert>

      <Card title="Tenant" desc="The steps below act on the signed-in user of the selected tenant.">
        <Alert variant="info" title="Sign in first">
          {slugValid ? (
            <>
              Sign in at <Link to={`${tenantPath}/login`}>{`${tenantPath}/login`}</Link> with a passkey, then use the
              steps below.
            </>
          ) : (
            <>Choose a tenant, then sign in at /t/{'{slug}'}/login with a passkey before using the steps below.</>
          )}
        </Alert>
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
      </Card>

      <Card
        title="TOTP enrollment"
        desc="POST /t/{slug}/api/v1/dash/totp/enroll, then POST /t/{slug}/api/v1/dash/totp/confirm with a code from the app."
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
        desc="POST /t/{slug}/api/v1/dash/email sends the link, then POST /t/{slug}/api/v1/email/verify consumes the token."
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
