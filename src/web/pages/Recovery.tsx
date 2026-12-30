import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import RecoveryRestrictedShell from '../components/RecoveryRestrictedShell';
import RecoveryEmailForm from '../components/recovery/RecoveryEmailForm';
import TotpChallengeInput from '../components/recovery/TotpChallengeInput';
import AssistedRecoveryStart from '../components/recovery/AssistedRecoveryStart';
import AssistedRequestForm from '../components/recovery/AssistedRequestForm';
import RecoveryPasskeyManager from '../components/recovery/RecoveryPasskeyManager';

type RecoveryStep = 'EMAIL' | 'TOTP' | 'ASSISTED_START' | 'ASSISTED_REQUEST' | 'PASSKEY' | 'ASSISTED_EXPIRED';

interface RecoveryEntry {
  // 'self' is the emailed self-service link (#token=). 'assisted' is the administrator's link (#assist=).
  mode: 'self' | 'assisted';
  token: string;
}

// The emailed link carries the magic token in the fragment (#token=... or #assist=...), so it never reaches
// the server in a request line or in logs.
function readRecoveryEntryFromHash(): RecoveryEntry | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const token = params.get('token')?.trim();
  if (token) return { mode: 'self', token };
  const assistToken = params.get('assist')?.trim();
  if (assistToken) return { mode: 'assisted', token: assistToken };
  return null;
}

export default function Recovery() {
  const { slug } = useParams();
  const navigate = useNavigate();
  // Read once on mount; the effect below clears the hash so the token does not linger in the URL.
  const [entry] = useState<RecoveryEntry | null>(readRecoveryEntryFromHash);
  const magicToken = entry?.token ?? null;
  const isAssisted = entry?.mode === 'assisted';
  const [currentStep, setCurrentStep] = useState<RecoveryStep>(() => {
    if (!entry) return 'EMAIL';
    return entry.mode === 'assisted' ? 'ASSISTED_START' : 'TOTP';
  });
  const [recoveryToken, setRecoveryToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [expiredNotice, setExpiredNotice] = useState(false);
  const registeringRef = useRef(false);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
  }, []);

  const handleSessionExpired = useCallback(() => {
    setRecoveryToken(null);
    setExpiresAt(null);
    // An assisted session ends with a request for a new link from the administrator, not the email form.
    if (isAssisted) {
      setCurrentStep('ASSISTED_EXPIRED');
      return;
    }
    setExpiredNotice(true);
    setCurrentStep('EMAIL');
  }, [isAssisted]);

  // While a registration is in flight the server's answer decides: expiring here would unmount the
  // passkey step and hide a success. The step checks the deadline itself if the attempt fails.
  const handleTimerExpired = useCallback(() => {
    if (registeringRef.current) return;
    handleSessionExpired();
  }, [handleSessionExpired]);

  const handleFinish = () => {
    navigate(slug ? `/t/${encodeURIComponent(slug)}/login` : '/', { replace: true, state: { recoverySuccess: true } });
  };

  if (!slug) {
    return (
      <RecoveryRestrictedShell>
        <div
          className="alert alert--error"
          role="alert"
          style={{ maxWidth: '420px', width: '100%', margin: '0 auto', fontSize: '13px' }}
        >
          Recovery needs a tenant. Open the recovery link from your recovery email.
        </div>
      </RecoveryRestrictedShell>
    );
  }

  return (
    <RecoveryRestrictedShell
      expiresAt={expiresAt}
      onSessionExpired={handleTimerExpired}
    >
      {expiredNotice && currentStep === 'EMAIL' && (
        <div
          className="alert alert--error"
          style={{ maxWidth: '420px', width: '100%', margin: '0 auto var(--space-4)', fontSize: '13px' }}
        >
            Your recovery session has expired. Please start the recovery process again.
        </div>
      )}

      {currentStep === 'EMAIL' && (
        <RecoveryEmailForm
          slug={slug}
          onRequestAssisted={() => {
            setExpiredNotice(false);
            setCurrentStep('ASSISTED_REQUEST');
          }}
        />
      )}

      {currentStep === 'TOTP' && magicToken && (
        <TotpChallengeInput
          slug={slug}
          magicToken={magicToken}
          onSuccess={(token, deadline) => {
            setRecoveryToken(token);
            setExpiresAt(deadline);
            setExpiredNotice(false);
            setCurrentStep('PASSKEY');
          }}
          onRequestAssisted={() => {
            setExpiredNotice(false);
            setCurrentStep('ASSISTED_REQUEST');
          }}
        />
      )}

      {currentStep === 'ASSISTED_REQUEST' && (
        <AssistedRequestForm slug={slug} onBack={() => setCurrentStep('EMAIL')} />
      )}

      {currentStep === 'ASSISTED_START' && magicToken && (
        <AssistedRecoveryStart
          slug={slug}
          magicToken={magicToken}
          onSuccess={(token, deadline) => {
            setRecoveryToken(token);
            setExpiresAt(deadline);
            setCurrentStep('PASSKEY');
          }}
        />
      )}

      {currentStep === 'ASSISTED_EXPIRED' && (
        <div
          className="alert alert--error"
          role="alert"
          style={{ maxWidth: '420px', width: '100%', margin: '0 auto', fontSize: '13px' }}
        >
          Your recovery session has expired. Ask your administrator for a new recovery link.
        </div>
      )}

      {currentStep === 'PASSKEY' && recoveryToken && (
        <RecoveryPasskeyManager
          slug={slug}
          recoveryToken={recoveryToken}
          expiresAt={expiresAt}
          assisted={isAssisted}
          onFinish={handleFinish}
          onExpired={handleSessionExpired}
          onBusyChange={(busy) => {
            registeringRef.current = busy;
          }}
          // Stops the countdown and hides the banner; the success screen stays on the current step.
          onRegistered={() => setExpiresAt(null)}
        />
      )}
    </RecoveryRestrictedShell>
  );
}
