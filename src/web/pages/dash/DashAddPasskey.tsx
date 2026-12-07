import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useSessionMe } from '../../context/sessionMe';
import { registerPasskey } from '../../lib/passkeys';
import { getStepUpExpiry, stepUpPath } from '../../lib/stepup';
import { tenantPathFor } from '../../lib/tenantPath';
import { ICONS } from '../../lib/icons';

function suggestName(): string {
  const ua = navigator.userAgent;
  if (ua.includes('iPhone')) return 'My iPhone';
  if (ua.includes('Android')) return 'My Android Phone';
  if (ua.includes('Mac OS')) return 'MacBook';
  if (ua.includes('Windows')) return 'Windows PC';
  return 'My Device';
}

type Step = 'checking' | 'create' | 'done';

// Creating a passkey needs an open step-up window (see /t/:slug/stepup). The server enforces it;
// this page only sends the user to the confirm screen when the window is closed or runs out.
export default function DashAddPasskey() {
  const me = useSessionMe();
  const navigate = useNavigate();
  const location = useLocation();
  const listPath = tenantPathFor(me.tenantSlug, '/dash/passkey');
  const confirmPath = stepUpPath(me.tenantSlug, location.pathname);

  const [step, setStep] = useState<Step>('checking');
  const [expiresAt, setExpiresAt] = useState(0);
  const [nickname, setNickname] = useState(suggestName);
  const [busy, setBusy] = useState<string | null>(null);
  const [savedName, setSavedName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getStepUpExpiry(me.tenantSlug)
      .then((expiry) => {
        if (!active) return;
        if (expiry === null) {
          navigate(confirmPath, { replace: true });
        } else {
          setExpiresAt(expiry);
          setStep('create');
        }
      })
      .catch(() => { if (active) setError('Could not check your confirmation. Try again.'); });
    return () => { active = false; };
  }, [me.tenantSlug, confirmPath, navigate]);

  useEffect(() => {
    if (step !== 'create') return;
    const timer = setTimeout(
      () => navigate(confirmPath, { replace: true }),
      Math.max(0, expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [step, expiresAt, confirmPath, navigate]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const name = nickname.trim();
    if (busy || !name) return;
    setError(null);
    try {
      const saved = await registerPasskey(me.tenantSlug, name, (phase) =>
        setBusy(phase === 'create'
          ? 'Waiting for fingerprint / face or PIN verification on this device...'
          : 'Saving passkey...'));
      setSavedName(saved.nickname?.trim() || name);
      setStep('done');
    } catch (err) {
      if (err instanceof Error && 'status' in err && err.status === 403) {
        navigate(confirmPath, { replace: true });
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not add the passkey.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Create a passkey</h1>
        <p>Name this device, then verify with Touch ID, Face ID, or Windows Hello.</p>
      </div>

      <div className="card stack" style={{ maxWidth: '520px' }}>
        {error && <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>{error}</div>}

        {busy && (
          <div className="alert alert--info" role="status" style={{ fontSize: '13px', alignItems: 'center' }}>
            <span className="spinner" />
            <span>{busy}</span>
          </div>
        )}

        {step === 'checking' && !error && (
          <div role="status" style={{ fontSize: '14px', color: 'var(--fg-muted)' }}>Checking your confirmation...</div>
        )}

        {step === 'create' && (
          <form onSubmit={(e) => void handleCreate(e)} className="stack">
            <div className="field">
              <label htmlFor="passkey-nickname" className="field__label">Device nickname</label>
              <input
                id="passkey-nickname"
                type="text"
                className="input"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="e.g. Work Laptop, Backup iPhone"
                maxLength={64}
                disabled={!!busy}
                required
              />
              <span className="field__hint">Confirmed. You have 5 minutes to finish.</span>
            </div>
            <div className="modal__footer">
              <Link to={listPath} className="btn" aria-disabled={!!busy}>Cancel</Link>
              <button type="submit" className="btn btn--primary" disabled={!!busy}>
                <FontAwesomeIcon icon={ICONS.passkey} />
                <span>Create Passkey</span>
              </button>
            </div>
          </form>
        )}

        {step === 'done' && (
          <div className="stack">
            <div className="alert alert--success" style={{ fontSize: '14px' }}>
              <FontAwesomeIcon icon={ICONS.check} style={{ marginTop: '3px' }} />
              <div>
                <div className="alert__title">Passkey added successfully</div>
                <div>The device <b>{savedName}</b> has been added to your account.</div>
              </div>
            </div>
            <div className="modal__footer">
              <button type="button" className="btn btn--primary" onClick={() => void navigate(listPath)}>Done</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
