import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { useSessionMe } from '../../context/sessionMe';
import SetupTotpModal from '../../components/dash/SetupTotpModal';
import { PasskeyApiError } from '../../lib/passkeys';
import { stepUpPath } from '../../lib/stepup';
import { startTotpEnroll } from '../../lib/totp';
import type { TotpEnrollment } from '../../lib/totp';
import { ICONS } from '../../lib/icons';

export default function DashTotp() {
  const me = useSessionMe();
  const navigate = useNavigate();
  const location = useLocation();

  // /dash/me is read once per session load, so remember a setup finished on this page.
  const [completedAt, setCompletedAt] = useState<number | null>(null);
  const [showCompletedNotice, setShowCompletedNotice] = useState(false);
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showWhatIsTotp, setShowWhatIsTotp] = useState(false);

  const enrolled = me.totpEnrolled || completedAt !== null;
  const connectedAt = completedAt ?? me.totpEnrolledAt;

  const goToStepUp = () => navigate(stepUpPath(me.tenantSlug, location.pathname));

  const handleSetup = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      // The server refuses with 403 before it creates a secret while step-up is closed.
      setEnrollment(await startTotpEnroll(me.tenantSlug));
    } catch (e) {
      if (e instanceof PasskeyApiError && e.status === 403) {
        goToStepUp();
        return;
      }
      setError(e instanceof Error ? e.message : 'Could not start TOTP setup.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestart = () => { setEnrollment(null); void handleSetup(); };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>TOTP Recovery</h1>
        <p>Manage your backup authenticator app used to verify account recovery in {me.tenantName}.</p>
      </div>

      {showCompletedNotice && (
        <div className="alert alert--success" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="row" style={{ gap: 'var(--space-2)', fontSize: '14px' }}>
            <FontAwesomeIcon icon={ICONS.check} />
            <span>TOTP is now active for account recovery.</span>
          </div>
          <button type="button" className="btn" style={{ minHeight: '32px' }} onClick={() => setShowCompletedNotice(false)}>
            Dismiss
          </button>
        </div>
      )}

      {error && <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>{error}</div>}

      <section className="totp-card">
        <div className="totp-card__left">
          <div>
            <div className="row" style={{ gap: 'var(--space-2)' }}>
              <span className="passkey-card__title">Authenticator app</span>
              {enrolled
                ? <span className="badge badge--success">Active</span>
                : <span className="badge badge--warning">Not set up</span>}
            </div>
            <div className="passkey-card__meta">
              {enrolled
                ? connectedAt !== null
                  ? `Connected ${new Date(connectedAt).toLocaleString()}`
                  : 'Connected'
                : 'Add an authenticator app so you can recover your account if you lose your passkeys.'}
            </div>
          </div>
        </div>

        <button type="button" className={enrolled ? 'btn' : 'btn btn--primary'} disabled={busy} aria-busy={busy} onClick={() => void handleSetup()}>
          {busy ? 'Starting...' : enrolled ? 'Reset' : 'Set up'}
        </button>
      </section>

      <div className="totp-footer-row">
        <button type="button" className="link-btn" onClick={() => setShowWhatIsTotp((prev) => !prev)}>
          <FontAwesomeIcon icon={ICONS.help} />
          <span>What is TOTP?</span>
        </button>
      </div>

      {showWhatIsTotp && (
        <div className="alert alert--info" style={{ fontSize: '13px', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div className="alert__title">What is TOTP (Time-based One-Time Password)?</div>
            <p style={{ margin: '6px 0 0' }}>
              TOTP creates a 6-digit authentication code that changes every 30 seconds in apps like Google Authenticator or Authy. In AegisID, this code serves as a backup factor when you lose your Passkey and need to recover your account. For security reasons, the system never displays the QR code again after setup.
            </p>
          </div>
          <button type="button" className="btn" style={{ minHeight: '32px' }} onClick={() => setShowWhatIsTotp(false)}>
            Close
          </button>
        </div>
      )}

      {enrollment && (
        <SetupTotpModal
          key={enrollment.attemptId}
          slug={me.tenantSlug}
          enrollment={enrollment}
          onClose={() => setEnrollment(null)}
          onCompleted={(at) => { setEnrollment(null); setCompletedAt(at); setShowCompletedNotice(true); }}
          onNeedStepUp={goToStepUp}
          onRestart={handleRestart}
          replacing={enrolled}
        />
      )}
    </div>
  );
}
