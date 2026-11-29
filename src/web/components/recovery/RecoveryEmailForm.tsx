import { useState } from 'react';
import type { FormEvent } from 'react';
import { Alert } from '../ui';
import BrandLogo from '../BrandLogo';

export default function RecoveryEmailForm({ slug }: { slug: string }) {
  const [status, setStatus] = useState<'idle' | 'submitting' | 'submitted'>('idle');
  const [email, setEmail] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;

    setStatus('submitting');
    setErrorMessage(null);
    try {
      const res = await fetch(`/t/${encodeURIComponent(slug)}/api/v1/recover/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (res.ok && body?.ok) {
        setStatus('submitted');
      } else {
        setErrorMessage(body?.error ?? `Request failed (HTTP ${res.status}). Please try again.`);
        setStatus('idle');
      }
    } catch {
      setErrorMessage('Network error. Check your connection and try again.');
      setStatus('idle');
    }
  };

  return (
    <div className="card stack" style={{ maxWidth: '420px', width: '100%', margin: '0 auto', textAlign: 'center' }}>
      <div style={{ marginBottom: 'var(--space-2)' }}>
        <BrandLogo />
        <h3 style={{ marginTop: 'var(--space-2)' }}>Self-service Recovery</h3>
      </div>

      <Alert variant="warning" title="Please enter your email address.">
        If the email address is valid and belongs to the organization, a recovery link, valid for 15 minutes, will be sent to you. Please check your inbox for instructions and to complete the recovery steps.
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

          {errorMessage && (
            <div className="alert alert--error" role="alert" style={{ textAlign: 'left', fontSize: '13px' }}>
              {errorMessage}
            </div>
          )}

          <button type="submit" className="btn btn--primary btn--block" disabled={status === 'submitting'}>
            {status === 'submitting' && <span className="spinner" />}
            Send recover request
          </button>
        </form>
      ) : (
        <div className="stack">
          <button className="btn btn--block" disabled style={{ background: 'var(--bg)', borderColor: 'var(--border)' }}>
            Check your mail
          </button>
        </div>
      )}
    </div>
  );
}
