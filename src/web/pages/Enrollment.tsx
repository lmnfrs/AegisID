import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import EnrollmentWizardShell from '../components/EnrollmentWizardShell';
import MagicLinkVerifier from '../components/enrollment/MagicLinkVerifier';
import PasskeyBindStep from '../components/enrollment/PasskeyBindStep';
import TotpQrBindStep from '../components/enrollment/TotpQrBindStep';
import { Alert } from '../components/ui';
import type { EnrollmentSession, TotpSetup } from '../lib/enrollment';

// The emailed link carries the token in the fragment (#token=...), so it never reaches the server
// in a request line or in logs.
function readLinkToken(): string | null {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
  return token && token.trim() ? token.trim() : null;
}

export default function Enrollment() {
  const navigate = useNavigate();
  const { slug } = useParams();
  // Kept in memory after the hash is cleared, so a timed-out session can start over without the email.
  const [linkToken] = useState(readLinkToken);
  const [currentStep, setCurrentStep] = useState(1);
  const [session, setSession] = useState<EnrollmentSession | null>(null);
  const [totp, setTotp] = useState<TotpSetup | null>(null);
  const [isComplete, setIsComplete] = useState(false);
  const [restarted, setRestarted] = useState(false);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
    // Opening a newer link in this tab changes only the fragment, which does not reload the page.
    const handleHashChange = () => {
      if (readLinkToken()) window.location.reload();
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // The server no longer accepts the session. The link may still be valid, so go back and start over.
  const handleSessionEnded = () => {
    setSession(null);
    setTotp(null);
    setRestarted(true);
    setCurrentStep(1);
  };

  const handleNext = () => {
    if (currentStep < 3) {
      setCurrentStep((prev) => prev + 1);
    } else {
      navigate(slug ? `/t/${encodeURIComponent(slug)}/login` : '/', { replace: true, state: { enrollmentSuccess: true } });
    }
  };

  const isStepDone = currentStep === 1 ? session !== null : currentStep === 2 ? totp !== null : isComplete;

  return (
    <EnrollmentWizardShell
      currentStep={currentStep}
      onNext={handleNext}
      onBack={() => setCurrentStep((prev) => Math.max(1, prev - 1))}
      isNextDisabled={!isStepDone}
      isBackDisabled={isComplete}
    >
      {/* Also shown after a reload, because the token is cleared from the URL. */}
      {(!slug || !linkToken) && (
        <Alert variant="info" title="Open your invitation link">
          Open the link from your invitation email to set up your account. If you reloaded this page, open the same
          link again.
        </Alert>
      )}

      {slug && linkToken && currentStep === 1 && (
        <MagicLinkVerifier
          slug={slug}
          linkToken={linkToken}
          user={session?.user ?? null}
          restarted={restarted}
          onStarted={setSession}
        />
      )}
      {slug && session && currentStep === 2 && (
        <PasskeyBindStep
          slug={slug}
          token={session.token}
          isDone={totp !== null}
          onRegistered={setTotp}
          onSessionEnded={handleSessionEnded}
        />
      )}
      {slug && session && totp && currentStep === 3 && (
        <TotpQrBindStep
          slug={slug}
          token={session.token}
          setup={totp}
          isVerified={isComplete}
          onVerified={() => setIsComplete(true)}
          onSessionEnded={handleSessionEnded}
        />
      )}
    </EnrollmentWizardShell>
  );
}
