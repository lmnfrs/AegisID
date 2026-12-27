import { useRef, useState } from 'react';
import ExpiredLinkView from '../ExpiredLinkView';
import Turnstile from '../Turnstile';
import type { TurnstileHandle } from '../Turnstile';
import { enrollmentErrorKind, startEnrollment } from '../../lib/enrollment';
import type { EnrollmentError, EnrollmentSession, EnrollmentUser } from '../../lib/enrollment';
import { TURNSTILE_BOT_CHECK_FAILED, TURNSTILE_LOAD_ERROR } from '../../lib/turnstile';

interface MagicLinkVerifierProps {
  slug: string;
  linkToken: string;
  // Set once the link has been accepted.
  user: EnrollmentUser | null;
  // True after a session ended and the wizard came back to this step.
  restarted: boolean;
  onStarted: (session: EnrollmentSession) => void;
}

const FAILED = 'Cannot verify your link. Please try again.';
const MESSAGES: Partial<Record<EnrollmentError, string>> = {
  bot_check: TURNSTILE_BOT_CHECK_FAILED,
  rate_limited: 'Too many requests. Please wait a minute and try again.',
  network: 'Network error. Check your connection and try again.',
};

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/);
  const last = words.length > 1 ? words[words.length - 1] : '';
  return ((Array.from(words[0])[0] ?? '') + (Array.from(last)[0] ?? '')).toUpperCase();
}

export default function MagicLinkVerifier({ slug, linkToken, user, restarted, onStarted }: MagicLinkVerifierProps) {
  const [isExpired, setIsExpired] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);
  // Each start invalidates the previous session, so never run two at once.
  const isStarting = useRef(false);

  const handleTurnstileToken = async (turnstileToken: string) => {
    if (isStarting.current) return;
    isStarting.current = true;
    setErrorMessage(null);
    try {
      onStarted(await startEnrollment(slug, linkToken, turnstileToken));
    } catch (err) {
      const kind = enrollmentErrorKind(err);
      if (kind === 'unauthorized') setIsExpired(true);
      else setErrorMessage(MESSAGES[kind] ?? FAILED);
    } finally {
      isStarting.current = false;
    }
  };

  if (isExpired) return <ExpiredLinkView purpose="enroll" slug={slug} />;

  if (!user) {
    return (
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
        {restarted && (
          <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
            Your setup session ended before it was complete, so you need to start again. If you already created a
            Passkey, you can delete it from your device.
          </div>
        )}
        {errorMessage ? (
          <>
            <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
              {errorMessage}
            </div>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setErrorMessage(null);
                // Turnstile tokens are single use. The reset issues a new one, which retries the link.
                turnstileRef.current?.reset();
              }}
            >
              Try again
            </button>
          </>
        ) : (
          <>
            <div className="spinner spinner--lg" />
            <p style={{ fontWeight: 600 }}>Verifying your invitation link...</p>
          </>
        )}
        <Turnstile
          ref={turnstileRef}
          action="enroll_start"
          onToken={(turnstileToken) => void handleTurnstileToken(turnstileToken)}
          onError={() => setErrorMessage(TURNSTILE_LOAD_ERROR)}
        />
      </div>
    );
  }

  const displayName = user.fullName?.trim() || user.username;

  return (
    <div className="stack" style={{ alignItems: 'center' }}>
      <h3 style={{ marginBottom: 'var(--space-4)' }}>Welcome!</h3>

      <div
        style={{
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          padding: 'var(--space-4)',
          display: 'flex',
          gap: 'var(--space-4)',
          alignItems: 'center',
          width: '100%',
          maxWidth: '350px',
        }}
      >
        <div
          style={{
            width: '40px',
            height: '40px',
            background: 'var(--info-bg)',
            color: 'var(--info)',
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          {initialsOf(displayName)}
        </div>
        <div>
          <div style={{ fontWeight: 600 }}>{displayName}</div>
          <div style={{ fontSize: '13px', color: 'var(--fg-muted)' }}>{user.email}</div>
        </div>
      </div>

      <p style={{ textAlign: 'center', marginTop: 'var(--space-4)', maxWidth: '400px' }}>
        Hello <b>{displayName}</b>, your account is ready for activation. Follow the next steps to complete the setup process.
      </p>
    </div>
  );
}
