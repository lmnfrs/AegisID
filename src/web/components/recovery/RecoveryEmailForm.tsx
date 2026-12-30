import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert } from '../ui';
import BrandLogo from '../BrandLogo';
import Turnstile from '../Turnstile';
import type { TurnstileHandle } from '../Turnstile';
import { TURNSTILE_BOT_CHECK_FAILED, TURNSTILE_LOAD_ERROR } from '../../lib/turnstile';

export default function RecoveryEmailForm({ slug, onRequestAssisted }: { slug: string; onRequestAssisted: () => void }) {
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
      const res = await fetch(`/t/${encodeURIComponent(slug)}/api/v1/recover/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-turnstile-response': turnstileToken },
        body: JSON.stringify({ email: trimmed }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (res.ok && body?.ok) {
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
        <h3 style={{ marginTop: 'var(--space-2)' }}>Self-service Recovery</h3>
      </div>

      <Alert variant="warning" title="Please enter your email address.">
        If the address belongs to an account in this organization that has an authenticator app set up, a recovery link, valid for 15 minutes, will be sent to it. Please check your inbox for instructions and to complete the recovery steps.
      </Alert>

      {status !== 'submitted' ? (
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
            action="recover_request"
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
            Send recovery link
          </button>
        </form>
      ) : (
        <div className="stack">
          <button className="btn btn--block" disabled style={{ background: 'var(--bg)', borderColor: 'var(--border)' }}>
            Check your mail
          </button>
        </div>
      )}

      <div>
        <button type="button" className="link-btn" onClick={onRequestAssisted}>
          Lost your authenticator app too?
        </button>
      </div>
    </div>
  );
}
