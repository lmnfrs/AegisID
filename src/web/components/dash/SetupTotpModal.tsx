import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import OtpInput6 from '../OtpInput6';
import { ICONS } from '../../lib/icons';
import { PasskeyApiError } from '../../lib/passkeys';
import { confirmTotp } from '../../lib/totp';
import type { TotpEnrollment } from '../../lib/totp';

interface SetupTotpModalProps {
  slug: string;
  enrollment: TotpEnrollment;
  onClose: () => void;
  onCompleted: (enrolledAt: number) => void;
  onRestart: () => void;
  replacing: boolean;
  // The step-up window closed while the modal was open.
  onNeedStepUp: () => void;
}

type Step = 'qr' | 'code';

// Shows the pending secret and verifies a code for setup or replacement.
export default function SetupTotpModal({ slug, enrollment, onClose, onCompleted, onNeedStepUp, onRestart, replacing }: SetupTotpModalProps) {
  const [step, setStep] = useState<Step>('qr');
  const [manual, setManual] = useState(false);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be blocked; the key is still shown.
    }
  };

  const handleConfirm = async (submitted: string) => {
    if (verifying) return;
    setVerifying(true);
    setError(null);
    try {
      const enrolledAt = await confirmTotp(slug, enrollment.attemptId, submitted);
      onCompleted(enrolledAt);
    } catch (e) {
      if (e instanceof PasskeyApiError && e.status === 403) {
        onNeedStepUp();
        return;
      }
      if (e instanceof PasskeyApiError && e.status === 409) {
        setExpired(true);
        setError('This setup attempt expired or was replaced. Restart setup to get a new QR code.');
      } else {
        setCode('');
        setError(e instanceof Error ? e.message : 'Could not confirm the code.');
      }
      setFocusSignal((n) => n + 1);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-totp-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !verifying) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '480px' }}>
        <div className="modal__header">
          <h2 id="setup-totp-title" className="modal__title">{replacing ? 'Reset TOTP Authenticator' : 'Set up TOTP Authenticator'}</h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" disabled={verifying} onClick={onClose}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="modal-steps" aria-label="Setup progress">
          <div className={`modal-step ${step === 'qr' ? 'modal-step--active' : 'modal-step--done'}`}>1. Scan QR Code</div>
          <div className={`modal-step ${step === 'code' ? 'modal-step--active' : ''}`}>2. Confirm Code</div>
        </div>

        {step === 'qr' && (
          <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
            {replacing && <p style={{ margin: 0 }}>Your current authenticator stays active until you confirm the new one.</p>}
            {!manual ? (
              <>
                <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
                  Scan the QR code with your Authenticator app (Google Authenticator, Microsoft Authenticator, etc.).
                </p>
                <div style={{ background: '#ffffff', padding: '12px', borderRadius: 'var(--radius)', border: '1px solid var(--border)', display: 'inline-flex' }}>
                  <QRCodeSVG value={enrollment.otpauth} size={160} level="M" />
                </div>
                <button type="button" className="link-btn" onClick={() => setManual(true)}>Can&apos;t scan the QR code?</button>
              </>
            ) : (
              <>
                <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
                  Enter this key in your Authenticator app. The system never shows it again after setup.
                </p>
                <div style={{ width: '100%', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 'var(--space-3)', wordBreak: 'break-all' }}>
                  <code style={{ fontFamily: 'var(--mono)', fontSize: '13px', fontWeight: 600 }}>{enrollment.secret}</code>
                </div>
                <button type="button" className="btn" onClick={() => void handleCopy()}>
                  <FontAwesomeIcon icon={copied ? ICONS.check : ICONS.copy} />
                  <span>{copied ? 'Copied!' : 'Copy key'}</span>
                </button>
                <button type="button" className="link-btn" onClick={() => setManual(false)}>Switch back to QR code</button>
              </>
            )}
            <div className="modal__footer" style={{ width: '100%' }}>
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <button type="button" className="btn btn--primary" onClick={() => setStep('code')}>
                <span>Next: Confirm Code</span>
                <FontAwesomeIcon icon={ICONS.arrowRight} />
              </button>
            </div>
          </div>
        )}

        {step === 'code' && (
          <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
              Enter the 6-digit code from your Authenticator app to turn TOTP on.
            </p>
            <div style={{ margin: 'var(--space-2) 0' }}>
              <OtpInput6
                value={code}
                onChange={(v) => { setCode(v); if (error) setError(null); }}
                onComplete={(v) => void handleConfirm(v)}
                disabled={verifying || expired}
                hasError={Boolean(error)}
                focusSignal={focusSignal}
              />
            </div>
            {verifying && (
              <div className="row" style={{ justifyContent: 'center', fontSize: '13px', color: 'var(--fg-muted)' }}>
                <span className="spinner" />
                <span>Verifying...</span>
              </div>
            )}
            {error && <div className="alert alert--error" style={{ width: '100%', textAlign: 'left', fontSize: '13px' }}>{error}</div>}
            {expired && <button type="button" className="btn" disabled={verifying} onClick={onRestart}>Restart setup</button>}
            <div className="modal__footer" style={{ width: '100%', justifyContent: 'space-between' }}>
              <button type="button" className="btn" disabled={verifying || expired} onClick={() => { setError(null); setCode(''); setStep('qr'); }}>
                Back to QR
              </button>
              <button type="button" className="btn btn--primary" disabled={verifying || expired || code.length < 6} onClick={() => void handleConfirm(code)}>
                Confirm &amp; Activate
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
