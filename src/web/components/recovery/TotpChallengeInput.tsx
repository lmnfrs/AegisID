import { useRef, useState } from 'react';
import OtpInput6 from '../OtpInput6';
import BrandLogo from '../BrandLogo';
import Turnstile from '../Turnstile';
import type { TurnstileHandle } from '../Turnstile';
import { TURNSTILE_BOT_CHECK_FAILED, TURNSTILE_LOAD_ERROR } from '../../lib/turnstile';

const MAX_TOTP_ATTEMPTS = 5;

interface TotpChallengeInputProps {
  slug: string;
  magicToken: string;
  onSuccess: (recoveryToken: string, expiresAt: number) => void;
}

export default function TotpChallengeInput({ slug, magicToken, onSuccess }: TotpChallengeInputProps) {
  const [code, setCode] = useState('');
  const [remainingAttempts, setRemainingAttempts] = useState(MAX_TOTP_ATTEMPTS);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const [showAdminHelp, setShowAdminHelp] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);

  const handleVerifyCode = async (submittedCode: string) => {
    if (isLocked || isVerifying || !turnstileToken) return;
    setIsVerifying(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`/t/${encodeURIComponent(slug)}/api/v1/recover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-turnstile-response': turnstileToken },
        body: JSON.stringify({ token: magicToken, code: submittedCode }),
      });
      // Captured before reading the body so the server-clock offset is not skewed by body parsing.
      const receivedAt = Date.now();
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; token?: string; expiresAt?: number; error?: string }
        | null;

      if (res.ok) {
        // The server has already consumed the link token, so a malformed success must not count as a wrong code.
        if (
          body?.ok &&
          typeof body.token === 'string' &&
          typeof body.expiresAt === 'number' &&
          Number.isFinite(body.expiresAt)
        ) {
          // The grant expiry is server-clock time. Shift it by the server's Date header so a wrong client clock
          // does not shorten or extend the countdown.
          const serverNow = Date.parse(res.headers.get('Date') ?? '');
          const deadline = Number.isFinite(serverNow)
            ? receivedAt + (body.expiresAt - serverNow)
            : body.expiresAt;
          onSuccess(body.token, deadline);
          return;
        }

        setCode('');
        setIsLocked(true);
        setErrorMessage('Unexpected server response. Please request a new recovery link.');
        return;
      }

      if (res.status === 429) {
        setCode('');
        setErrorMessage('Too many requests. Please wait a moment and try again.');
        setFocusSignal((prev) => prev + 1);
        return;
      }

      // A failed bot check is not a wrong code, so it does not spend an attempt.
      if (res.status === 403) {
        setCode('');
        setErrorMessage(TURNSTILE_BOT_CHECK_FAILED);
        setFocusSignal((prev) => prev + 1);
        return;
      }

      // The server answers every failure the same way (wrong code, expired or spent token),
      // so each failed submission counts against the attempt budget.
      const nextAttempts = remainingAttempts - 1;
      setRemainingAttempts(nextAttempts);
      setCode('');

      if (nextAttempts <= 0) {
        setIsLocked(true);
        setErrorMessage(
          'You have exceeded the maximum number of attempts. This recovery link is no longer valid. Please request a new recovery link.'
        );
      } else {
        setErrorMessage(
          `Invalid TOTP code. You have ${nextAttempts}/${MAX_TOTP_ATTEMPTS} attempts remaining.`
        );
        setFocusSignal((prev) => prev + 1);
      }
    } catch {
      setCode('');
      setErrorMessage('Network error. Check your connection and try again.');
      setFocusSignal((prev) => prev + 1);
    } finally {
      // Tokens are single use: reset the widget and forget the token after every request.
      turnstileRef.current?.reset();
      setTurnstileToken(null);
      setIsVerifying(false);
    }
  };

  return (
    <div className="card stack" style={{ maxWidth: '420px', width: '100%', margin: '0 auto', textAlign: 'center' }}>
      <div style={{ marginBottom: 'var(--space-2)' }}>
        <BrandLogo />
        <h3 style={{ marginTop: 'var(--space-2)' }}>Enter your TOTP code</h3>
        <p className="field__hint" style={{ marginTop: 'var(--space-1)' }}>
          Enter 6-digit code in your Authenticator application
        </p>
      </div>

      <div style={{ margin: 'var(--space-4) 0' }}>
        <OtpInput6
          value={code}
          onChange={(nextVal) => {
            setCode(nextVal);
            if (errorMessage) setErrorMessage(null);
          }}
          onComplete={handleVerifyCode}
          disabled={isLocked || isVerifying || !turnstileToken}
          hasError={Boolean(errorMessage)}
          focusSignal={focusSignal}
        />
      </div>

      <Turnstile
        ref={turnstileRef}
        action="recover"
        onToken={(token) => setTurnstileToken(token)}
        onError={() => setErrorMessage(TURNSTILE_LOAD_ERROR)}
        onExpired={() => setTurnstileToken(null)}
      />

      {isVerifying && (
        <div className="row" style={{ justifyContent: 'center', color: 'var(--fg-muted)', fontSize: '13px' }}>
          <span className="spinner" /> Verifying TOTP code...
        </div>
      )}

      {errorMessage && (
        <div className="alert alert--error" role="alert" style={{ textAlign: 'left', fontSize: '13px' }}>
          {errorMessage}
        </div>
      )}

      <div style={{ fontSize: '13px', color: 'var(--fg-muted)', marginTop: 'var(--space-2)' }}>
        Lost your TOTP?{' '}
        <button
            type="button"
            onClick={() => setShowAdminHelp((prev) => !prev)}
            style={{
            color: 'var(--info)',
            background: 'transparent',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            font: 'inherit',
            textDecoration: 'underline',
            }}
        >
            Sent request to Admin
        </button>
        </div>

        {showAdminHelp && (
        <div className="alert alert--info" style={{ textAlign: 'left', fontSize: '13px' }}>
            If you have lost access to your TOTP device, please contact your system administrator to reset your TOTP settings. They will assist you in regaining access to your account.
        </div>
        )}
    </div>
  );
}
