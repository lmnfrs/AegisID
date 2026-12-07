import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useSessionMe } from '../../context/sessionMe';
import { confirmWithPasskey, registerPasskey } from '../../lib/passkeys';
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

type Step = 'confirm' | 'create' | 'done';

// Two steps on one page. The server holds the step-up window (5 minutes, on the session); the page
// only mirrors it, and any 403 from the register routes sends the user back to step 1.
export default function DashAddPasskey() {
  const me = useSessionMe();
  const navigate = useNavigate();
  const listPath = tenantPathFor(me.tenantSlug, '/dash/passkey');

  const [step, setStep] = useState<Step>('confirm');
  const [expiresAt, setExpiresAt] = useState(0);
  const [nickname, setNickname] = useState(suggestName);
  const [busy, setBusy] = useState<string | null>(null);
  const [savedName, setSavedName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (step !== 'create') return;
    const timer = setTimeout(() => {
      setStep('confirm');
      setError('Confirmation expired. Confirm with an existing passkey again.');
    }, Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [step, expiresAt]);

  const handleConfirm = async () => {
    if (busy) return;
    setBusy('Confirm it is you with one of your existing passkeys...');
    setError(null);
    try {
      setExpiresAt(await confirmWithPasskey(me.tenantSlug));
      setStep('create');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not confirm.');
    } finally {
      setBusy(null);
    }
  };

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
        setStep('confirm');
        setError('Confirmation expired. Confirm with an existing passkey again.');
      } else {
        setError(err instanceof Error ? err.message : 'Could not add the passkey.');
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>{step === 'confirm' ? 'Confirm it is you' : 'Create a passkey'}</h1>
        <p>
          {step === 'confirm'
            ? 'To add a passkey, first confirm with one you already have.'
            : 'Name this device, then verify with Touch ID, Face ID, or Windows Hello.'}
        </p>
      </div>

      <div className="card stack" style={{ maxWidth: '520px' }}>
        {error && <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>{error}</div>}

        {busy && (
          <div className="alert alert--info" role="status" style={{ fontSize: '13px', alignItems: 'center' }}>
            <span className="spinner" />
            <span>{busy}</span>
          </div>
        )}

        {step === 'confirm' && (
          <div className="modal__footer">
            <Link to={listPath} className="btn" aria-disabled={!!busy}>Cancel</Link>
            <button type="button" className="btn btn--primary" disabled={!!busy} onClick={() => void handleConfirm()}>
              <FontAwesomeIcon icon={ICONS.passkey} />
              <span>Confirm with passkey</span>
            </button>
          </div>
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
