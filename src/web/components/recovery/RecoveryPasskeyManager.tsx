import { useRef, useState } from 'react';
import { guessDeviceName } from '../../lib/deviceName';
import { RecoveryPasskeyFailure, registerRecoveryPasskey } from '../../lib/recoveryPasskey';
import { TURNSTILE_BOT_CHECK_FAILED, TURNSTILE_LOAD_ERROR } from '../../lib/turnstile';
import BrandLogo from '../BrandLogo';
import Turnstile from '../Turnstile';
import type { TurnstileHandle } from '../Turnstile';

// recoveryToken: short-lived recovery JWT from POST /recover. Held in memory only. The server
// accepts it once: the new passkey replaces every old one and ends the user's sessions.
interface RecoveryPasskeyManagerProps {
  slug: string;
  recoveryToken: string;
  // Client-clock epoch ms. Null once the passkey is registered.
  expiresAt: number | null;
  onFinish: () => void;
  onExpired: () => void;
  onBusyChange: (busy: boolean) => void;
  onRegistered: () => void;
  // True for an administrator-started recovery. Only the success text differs.
  assisted?: boolean;
}

type Status = 'idle' | 'waiting' | 'verifying_server' | 'success' | 'error';

const MESSAGES = {
  bot_check: TURNSTILE_BOT_CHECK_FAILED,
  rate_limited: 'Too many requests. Please wait a moment and try again.',
  cancelled: 'You cancelled the Passkey registration or your device does not support it.',
  duplicate: 'This device already has a registered Passkey. Use a different authenticator.',
  failed: 'Cannot register Passkey. Please try again.',
} as const;

export default function RecoveryPasskeyManager({
  slug,
  recoveryToken,
  expiresAt,
  onFinish,
  onExpired,
  onBusyChange,
  onRegistered,
  assisted = false,
}: RecoveryPasskeyManagerProps) {
  const [status, setStatus] = useState<Status>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deviceName] = useState(guessDeviceName);
  const [optionsToken, setOptionsToken] = useState<string | null>(null);
  const [verifyToken, setVerifyToken] = useState<string | null>(null);
  const optionsRef = useRef<TurnstileHandle>(null);
  const verifyRef = useRef<TurnstileHandle>(null);

  const handleRecover = async () => {
    if (!optionsToken || !verifyToken) return;
    onBusyChange(true);
    setStatus('waiting');
    setErrorMessage(null);
    try {
      await registerRecoveryPasskey({
        slug,
        recoveryToken,
        optionsTurnstile: optionsToken,
        verifyTurnstile: verifyToken,
        nickname: `${deviceName} (Recovered)`,
      });
      setStatus('success');
      onRegistered();
    } catch (err) {
      const kind = err instanceof RecoveryPasskeyFailure ? err.kind : 'failed';
      // The countdown does not expire the session mid-request, so check the deadline here.
      if (kind === 'expired' || (expiresAt !== null && Date.now() >= expiresAt)) {
        onExpired();
        return;
      }
      setStatus('error');
      setErrorMessage(MESSAGES[kind]);
    } finally {
      onBusyChange(false);
      // Both Turnstile tokens are single use.
      optionsRef.current?.reset();
      verifyRef.current?.reset();
      setOptionsToken(null);
      setVerifyToken(null);
    }
  };

  const isBusy = status === 'waiting';

  return (
    <div className="card stack" style={{ maxWidth: '420px', width: '100%', margin: '0 auto', textAlign: 'center' }}>
      <div style={{ marginBottom: 'var(--space-2)' }}>
        <BrandLogo />
        <h3 style={{ marginTop: 'var(--space-2)' }}>Recover your Passkey</h3>
      </div>

      <div style={{ textAlign: 'left', fontSize: '13px', color: 'var(--fg-muted)' }}>
        <p style={{ margin: '0 0 var(--space-2)' }}>
          To ensure system security, we will <b>delete all your lost passkeys</b> before creating a new one.
        </p>
        <p style={{ margin: 0 }}>
          Please confirm that the device you intend to use (<b>{deviceName}</b>) belongs to you and is protected by a secure authentication method.
        </p>
      </div>

      {errorMessage && (
        <div className="alert alert--error" style={{ textAlign: 'left', fontSize: '13px' }}>
          {errorMessage}
        </div>
      )}

      {status !== 'success' && (
        <>
          <Turnstile
            ref={optionsRef}
            action="recover_passkey_options"
            onToken={setOptionsToken}
            onError={() => setErrorMessage(TURNSTILE_LOAD_ERROR)}
            onExpired={() => setOptionsToken(null)}
          />
          <Turnstile
            ref={verifyRef}
            action="recover_passkey_verify"
            onToken={setVerifyToken}
            onError={() => setErrorMessage(TURNSTILE_LOAD_ERROR)}
            onExpired={() => setVerifyToken(null)}
          />
        </>
      )}

      <div style={{ marginTop: 'var(--space-2)' }}>
        {(status === 'idle' || status === 'error') && (
          <button
            type="button"
            className="btn btn--primary btn--block"
            onClick={handleRecover}
            disabled={!optionsToken || !verifyToken}
          >
            Delete lost Passkeys &amp; Add new Passkey
          </button>
        )}

        {isBusy && (
          <button type="button" className="btn btn--primary btn--block" disabled aria-busy="true">
            <span className="spinner" />
            Waiting for Verification...
          </button>
        )}

        {status === 'success' && (
          <div className="stack">
            <div className="alert alert--success" style={{ textAlign: 'left', fontSize: '13px' }}>
              {assisted
                ? 'New Passkey has been successfully registered! Your authenticator app was removed. Set it up again after you sign in.'
                : 'New Passkey has been successfully registered! You can now use it to log in.'}
            </div>
            <button type="button" className="btn btn--primary btn--block" onClick={onFinish}>
              Return to login
            </button>
          </div>
        )}
      </div>
    </div>
  );
}