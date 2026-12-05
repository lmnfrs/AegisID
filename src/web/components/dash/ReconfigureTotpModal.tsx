import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { usePasskeyAuth } from '../../hooks/usePasskeyAuth';
import OtpInput6 from '../OtpInput6';
import { ICONS } from '../../lib/icons';

interface ReconfigureTotpModalProps {
  isOpen: boolean;
  userEmail: string;
  tenantName: string;
  tenantSlug: string;
  onClose: () => void;
  onCompleted: () => void;
}

type ResetStep = 1 | 2 | 3;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function generateMockBase32Secret(length = 32): string {
  const alphabetLength = BASE32_ALPHABET.length;
  const maxUnbiased = Math.floor(256 / alphabetLength) * alphabetLength;
  let secret = '';

  while (secret.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length - secret.length));
    for (let i = 0; i < bytes.byteLength && secret.length < length; i++) {
      const byte = bytes[i];
      if (byte >= maxUnbiased) {
        continue;
      }
      secret += BASE32_ALPHABET[byte % alphabetLength];
    }
  }

  return secret;
}

export default function ReconfigureTotpModal({
  isOpen,
  userEmail,
  tenantName,
  tenantSlug,
  onClose,
  onCompleted,
}: ReconfigureTotpModalProps) {
  const { status, errorMessage, loginWithPasskey, resetStatus } = usePasskeyAuth(tenantSlug);

  const [step, setStep] = useState<ResetStep>(1);
  const [secretKey, setSecretKey] = useState('');
  const [isManualMode, setIsManualMode] = useState(false);
  const [copied, setCopied] = useState(false);

  const [otpCode, setOtpCode] = useState('');
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setSecretKey('');
      setIsManualMode(false);
      setCopied(false);
      setOtpCode('');
      setOtpError(null);
      setIsVerifyingOtp(false);
      setFocusSignal(0);
      resetStatus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isPasskeyBusy = status === 'waiting' || status === 'verifying_server';
  const isBusy = isPasskeyBusy || isVerifyingOtp;

  const otpAuthUri = secretKey
    ? `otpauth://totp/AegisID%20(${encodeURIComponent(tenantName)}):${encodeURIComponent(userEmail)}?secret=${secretKey}&issuer=AegisID`
    : '';

  // Require Passkey verification before generating a new TOTP secret
  const handleVerifyPasskey = async () => {
    const result = await loginWithPasskey(userEmail, { tenantSlug });
    if (result?.ok) {
      // TODO: Call POST /t/:slug/api/v1/dash/totp/reconfigure/init to get a new secret from the backend
      setSecretKey(generateMockBase32Secret(32));
      setStep(2);
    }
  };

  const handleCopySecret = async () => {
    if (!secretKey) return;
    try {
      await navigator.clipboard.writeText(secretKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore if clipboard access is blocked
    }
  };

  // Handle OTP confirmation and activation
  const handleConfirmOtp = async (submittedCode: string) => {
    if (isVerifyingOtp) return;
    setIsVerifyingOtp(true);
    setOtpError(null);

    try {
      // TODO: Call POST /t/:slug/api/v1/dash/totp/reconfigure/verify
      await new Promise((resolve) => setTimeout(resolve, 400));

      if (submittedCode === '123456') {
        onCompleted();
        onClose();
        return;
      }

      setOtpCode('');
      setOtpError('Invalid OTP code. Please enter a new code from your Authenticator app.');
      setFocusSignal((prev) => prev + 1);
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reconfigure-totp-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '480px' }}>
        <div className="modal__header">
          <h2 id="reconfigure-totp-title" className="modal__title">
            Reset TOTP Authenticator
          </h2>
          <button
            type="button"
            className="inline-icon-btn"
            aria-label="Close modal"
            disabled={isBusy}
            onClick={onClose}
          >
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <div className="modal-steps" aria-label="Reconfiguration progress">
          <div className={`modal-step ${step === 1 ? 'modal-step--active' : 'modal-step--done'}`}>
            1. Verify Passkey
          </div>
          <div
            className={`modal-step ${
              step === 2 ? 'modal-step--active' : step > 2 ? 'modal-step--done' : ''
            }`}
          >
            2. New QR Code
          </div>
          <div className={`modal-step ${step === 3 ? 'modal-step--active' : ''}`}>
            3. Confirm Code
          </div>
        </div>

        {step === 1 && (
          <div className="stack">
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
              To protect your account, you need to verify with your <b>current Passkey</b> before creating a new TOTP key. Once completed, the old Authenticator app will immediately become invalid.
            </p>

            {isPasskeyBusy && (
              <div className="alert alert--info" style={{ fontSize: '13px', alignItems: 'center' }}>
                <span className="spinner" />
                <span>
                  {status === 'waiting'
                    ? 'Waiting for fingerprint / face or PIN verification on your device...'
                    : 'Verifying Passkey signature...'}
                </span>
              </div>
            )}

            {errorMessage && (
              <div className="alert alert--error" style={{ fontSize: '13px' }}>
                {errorMessage}
              </div>
            )}

            <div className="modal__footer">
              <button type="button" className="btn" disabled={isPasskeyBusy} onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={isPasskeyBusy}
                aria-busy={isPasskeyBusy}
                onClick={handleVerifyPasskey}
              >
                {isPasskeyBusy ? (
                  <>
                    <span className="spinner" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={ICONS.passkey} />
                    <span>Verify with Passkey</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
            {!isManualMode ? (
              <>
                <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
                  To activate the new TOTP Authenticator, scan the QR code below with your Authenticator app (Google Authenticator, Microsoft Authenticator, etc.).
                </p>

                <div
                  style={{
                    background: '#ffffff',
                    padding: '12px',
                    borderRadius: 'var(--radius)',
                    border: '1px solid var(--border)',
                    display: 'inline-flex',
                  }}
                >
                  <QRCodeSVG value={otpAuthUri} size={160} level="M" />
                </div>

                <button type="button" className="link-btn" onClick={() => setIsManualMode(true)}>
                  Can&apos;t scan the QR code?
                </button>
              </>
            ) : (
              <>
                <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
                  Copy the following secret key and manually enter it into your Authenticator app. Make sure to enter it exactly as shown, including uppercase letters and numbers.
                </p>

                <div
                  style={{
                    width: '100%',
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                    padding: 'var(--space-3)',
                    wordBreak: 'break-all',
                  }}
                >
                  <code style={{ fontFamily: 'var(--mono)', fontSize: '13px', fontWeight: 600 }}>
                    {secretKey}
                  </code>
                </div>

                <button type="button" className="btn" onClick={handleCopySecret}>
                  <FontAwesomeIcon icon={copied ? ICONS.check : ICONS.copy} />
                  <span>{copied ? 'Copied!' : 'Copy key'}</span>
                </button>

                <button type="button" className="link-btn" onClick={() => setIsManualMode(false)}>
                  Switch back to QR code
                </button>
              </>
            )}

            <div className="modal__footer" style={{ width: '100%' }}>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="btn btn--primary" onClick={() => setStep(3)}>
                <span>Next: Confirm Code</span>
                <FontAwesomeIcon icon={ICONS.arrowRight} />
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--fg-muted)' }}>
              Enter the 6-digit code generated by your Authenticator app to confirm and activate the new TOTP configuration.
            </p>

            <div style={{ margin: 'var(--space-2) 0' }}>
              <OtpInput6
                value={otpCode}
                onChange={(val) => {
                  setOtpCode(val);
                  if (otpError) setOtpError(null);
                }}
                onComplete={handleConfirmOtp}
                disabled={isVerifyingOtp}
                hasError={Boolean(otpError)}
                focusSignal={focusSignal}
              />
            </div>

            {isVerifyingOtp && (
              <div className="row" style={{ justifyContent: 'center', fontSize: '13px', color: 'var(--fg-muted)' }}>
                <span className="spinner" />
                <span>Waiting for verification and saving the new TOTP configuration...</span>
              </div>
            )}

            {otpError && (
              <div className="alert alert--error" style={{ width: '100%', textAlign: 'left', fontSize: '13px' }}>
                {otpError}
              </div>
            )}

            <div className="modal__footer" style={{ width: '100%', justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn"
                disabled={isVerifyingOtp}
                onClick={() => {
                  setOtpError(null);
                  setOtpCode('');
                  setStep(2);
                }}
              >
                Back to QR
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={isVerifyingOtp || otpCode.length < 6}
                onClick={() => handleConfirmOtp(otpCode)}
              >
                Confirm &amp; Activate
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}