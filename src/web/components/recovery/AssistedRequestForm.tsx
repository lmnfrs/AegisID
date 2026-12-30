import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert } from '../ui';
import BrandLogo from '../BrandLogo';
import Turnstile from '../Turnstile';
import type { TurnstileHandle } from '../Turnstile';
import { TURNSTILE_BOT_CHECK_FAILED, TURNSTILE_LOAD_ERROR } from '../../lib/turnstile';

interface AssistedRequestFormProps {
  slug: string;
  onBack: () => void;
}

export default function AssistedRequestForm({ slug, onBack }: AssistedRequestFormProps) {
  const [status, setStatus] = useState<'idle' | 'submitting' | 'submitted'>('idle');
  const [email, setEmail] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !turnstileToken) return;

    setStatus('submitting');
    setErrorMessage(null);
    try {
      const res = await fetch(`/t/${encodeURIComponent(slug)}/api/v1/recover/assisted/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-turnstile-response': turnstileToken },
        body: JSON.stringify({ email: trimmed }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (res.ok && body?.ok === true) {
        setStatus('submitted');
      } else {
        setErrorMessage(
          res.status === 403
            ? TURNSTILE_BOT_CHECK_FAILED
            : (body?.error ?? `Request failed (HTTP ${res.status}). Please try again.`)
        );
        setStatus('idle');
      }
    } catch {
      setErrorMessage('Network error. Check your connection and try again.');
      setStatus('idle');
    } finally {
      // Tokens are single use: reset the widget and forget the token after every request.
      turnstileRef.current?.reset();
      setTurnstileToken(null);
    }
  };

  return (
    <div className="card stack" style={{ maxWidth: '420px', width: '100%', margin: '0 auto', textAlign: 'center' }}>
      <div style={{ marginBottom: 'var(--space-2)' }}>
        <BrandLogo />
        <h3 style={{ marginTop: 'var(--space-2)' }}>Ask for account recovery</h3>
      </div>

      {status !== 'submitted' ? (
        <>
          <Alert variant="info">
            Use this if you have lost your passkeys and your authenticator app. Your organization's administrators will see
            the request. They must check your identity before they send a recovery link by email.
          </Alert>

          <form onSubmit={handleSubmit} className="stack">
            <div className="field" style={{ textAlign: 'left' }}>
              <label className="field__label" style={{ color: 'var(--accent)', fontSize: '12px' }}>Email</label>
              <input
                type="email"
                className="input"
                style={{ borderColor: 'var(--accent)' }}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={status === 'submitting'}
                required
              />
            </div>

            <Turnstile
              ref={turnstileRef}
              action="recover_assisted_request"
              onToken={(token) => setTurnstileToken(token)}
              onError={() => setErrorMessage(TURNSTILE_LOAD_ERROR)}
              onExpired={() => setTurnstileToken(null)}
            />

            {errorMessage && (
              <div className="alert alert--error" role="alert" style={{ textAlign: 'left', fontSize: '13px' }}>
                {errorMessage}
              </div>
            )}

            <button
              type="submit"
              className="btn btn--primary btn--block"
              disabled={status === 'submitting' || !turnstileToken}
            >
              {status === 'submitting' && <span className="spinner" />}
              Send request
            </button>
          </form>
        </>
      ) : (
        <div role="status" style={{ textAlign: 'left', fontSize: '14px' }}>
          If this address belongs to an eligible account, your administrators can now see the request. Contact an
          administrator so they can check your identity. The request expires after 7 days.
        </div>
      )}

      <div>
        <button type="button" className="link-btn" onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}
