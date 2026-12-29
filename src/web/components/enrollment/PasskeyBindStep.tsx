import { useState } from 'react';
import { guessDeviceName } from '../../lib/deviceName';
import { enrollmentErrorKind, enrollmentServerMessage, registerEnrollmentPasskey } from '../../lib/enrollment';
import type { EnrollmentError, TotpSetup } from '../../lib/enrollment';

interface PasskeyBindStepProps {
  slug: string;
  token: string;
  isDone: boolean;
  onRegistered: (setup: TotpSetup) => void;
  onSessionEnded: () => void;
}

const FAILED = 'Cannot register Passkey. Please try again.';
const MESSAGES: Partial<Record<EnrollmentError, string>> = {
  cancelled: 'You cancelled the Passkey registration or your device does not support it.',
  duplicate: 'This Passkey is already registered. Use a different authenticator.',
  rate_limited: 'Too many requests. Please wait a minute and try again.',
  network: 'Network error. Check your connection and try again.',
};

export default function PasskeyBindStep({ slug, token, isDone, onRegistered, onSessionEnded }: PasskeyBindStepProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deviceName] = useState(guessDeviceName);

  const handleCreatePasskey = async () => {
    setIsBusy(true);
    setErrorMessage(null);
    try {
      onRegistered(await registerEnrollmentPasskey(slug, token, deviceName));
    } catch (err) {
      const kind = enrollmentErrorKind(err);
      if (kind === 'unauthorized') {
        onSessionEnded();
        return;
      }
      setErrorMessage(enrollmentServerMessage(err) ?? MESSAGES[kind] ?? FAILED);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
      <p>
        Current device: <b>{deviceName}</b>
      </p>

      {errorMessage && (
        <div className="alert alert--error" role="alert" style={{ marginBottom: 'var(--space-4)', fontSize: '13px' }}>
          {errorMessage}
        </div>
      )}

      <div style={{ marginTop: 'var(--space-4)' }}>
        {isDone ? (
          <div className="alert alert--success" role="status" style={{ fontSize: '13px' }}>
            Passkey created. Continue to set up TOTP and activate your account.
          </div>
        ) : (
          <button
            type="button"
            className="btn btn--primary"
            onClick={handleCreatePasskey}
            disabled={isBusy}
            aria-busy={isBusy}
          >
            {isBusy && <span className="spinner" style={{ marginRight: '8px' }} />}
            {isBusy ? 'Waiting for Verification...' : 'Create Passkey for this device'}
          </button>
        )}
      </div>
    </div>
  );
}
