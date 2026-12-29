import { useRef, useState } from 'react';
import { Alert, Button } from '../ui';
import BrandLogo from '../BrandLogo';
import Turnstile from '../Turnstile';
import type { TurnstileHandle } from '../Turnstile';
import { TURNSTILE_BOT_CHECK_FAILED, TURNSTILE_LOAD_ERROR } from '../../lib/turnstile';
import { clientDeadlineFromServer } from '../../lib/serverDeadline';

interface AssistedRecoveryStartProps {
  slug: string;
  magicToken: string;
  onSuccess: (recoveryToken: string, expiresAt: number) => void;
}

const INVALID_LINK_MESSAGE =
  'This recovery link is invalid or has expired. Ask your administrator for a new recovery link.';

// Nothing is sent until the user clicks Continue, so opening the link alone does not use it up. A bot
// check or rate limit refusal leaves the link usable; a 400 means it can no longer be used.
export default function AssistedRecoveryStart({ slug, magicToken, onSuccess }: AssistedRecoveryStartProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [linkUnusable, setLinkUnusable] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileHandle>(null);

  const handleContinue = async () => {
    if (isBusy || linkUnusable || !turnstileToken) return;
    setIsBusy(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`/t/${encodeURIComponent(slug)}/api/v1/recover/assisted`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-turnstile-response': turnstileToken },
        body: JSON.stringify({ token: magicToken }),
      });
      // Captured before reading the body so the server-clock offset is not skewed by body parsing.
      const receivedAt = Date.now();
      const body = (await res.json().catch(() => null)) as
        | { ok?: boolean; token?: string; expiresAt?: number; error?: string }
        | null;

      if (res.ok) {
        // The server has already consumed the link token, so a malformed success cannot be retried.
        if (
          body?.ok &&
          typeof body.token === 'string' &&
          typeof body.expiresAt === 'number' &&
          Number.isFinite(body.expiresAt)
        ) {
          const deadline = clientDeadlineFromServer(res.headers.get('Date'), body.expiresAt, receivedAt);
          onSuccess(body.token, deadline);
          return;
        }

        setLinkUnusable(true);
        setErrorMessage('Unexpected server response. Ask your administrator for a new recovery link.');
        return;
      }

      if (res.status === 400) {
        setLinkUnusable(true);
        setErrorMessage(INVALID_LINK_MESSAGE);
      } else if (res.status === 403) {
        setErrorMessage(TURNSTILE_BOT_CHECK_FAILED);
      } else if (res.status === 429) {
        setErrorMessage('Too many requests. Please wait a moment and try again.');
      } else {
        setErrorMessage('The recovery could not be started. Please try again.');
      }
    } catch {
      setErrorMessage('Network error. Check your connection and try again.');
    } finally {
      // Tokens are single use: reset the widget and forget the token after every request.
      turnstileRef.current?.reset();
      setTurnstileToken(null);
      setIsBusy(false);
    }
  };

  return (
    <div className="card stack" style={{ maxWidth: '420px', width: '100%', margin: '0 auto', textAlign: 'center' }}>
      <div style={{ marginBottom: 'var(--space-2)' }}>
        <BrandLogo />
        <h3 style={{ marginTop: 'var(--space-2)' }}>Assisted Recovery</h3>
      </div>

      <Alert variant="warning" title="Your administrator started this recovery.">
        Continuing will:
        <ul style={{ margin: 'var(--space-2) 0 0', paddingLeft: '20px', textAlign: 'left' }}>
          <li>replace all of your passkeys with the new passkey you register next;</li>
          <li>sign you out of every session;</li>
          <li>remove your authenticator app (TOTP). You will set it up again after you sign in.</li>
        </ul>
      </Alert>

      {!linkUnusable && (
        <Turnstile
          ref={turnstileRef}
          action="recover_assisted"
          onToken={(token) => setTurnstileToken(token)}
          onError={() => setErrorMessage(TURNSTILE_LOAD_ERROR)}
          onExpired={() => setTurnstileToken(null)}
        />
      )}

      {errorMessage && (
        <div className="alert alert--error" role="alert" style={{ textAlign: 'left', fontSize: '13px' }}>
          {errorMessage}
        </div>
      )}

      <Button
        variant="primary"
        isBlock
        isLoading={isBusy}
        disabled={!turnstileToken || linkUnusable}
        onClick={() => void handleContinue()}
      >
        {isBusy ? 'Starting recovery...' : 'Continue'}
      </Button>
    </div>
  );
}
