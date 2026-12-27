import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface Props {
  children: ReactNode;
  // Client-clock epoch ms when the recovery session ends. The banner shows only when this is set.
  expiresAt?: number | null;
  onSessionExpired?: () => void;
}

function secondsUntil(expiresAt: number): number {
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
}

function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

interface CountdownBannerProps {
  expiresAt: number;
  onExpired?: () => void;
}

function RecoveryCountdownBanner({ expiresAt, onExpired }: CountdownBannerProps) {
  const [secondsLeft, setSecondsLeft] = useState(() => secondsUntil(expiresAt));
  const expiredNotifiedRef = useRef(false);

  useEffect(() => {
    const notifyIfExpired = () => {
      if (secondsUntil(expiresAt) === 0 && !expiredNotifiedRef.current) {
        expiredNotifiedRef.current = true;
        onExpired?.();
      }
    };

    // Recompute from the deadline on every check: background tabs throttle intervals and laptops sleep.
    const check = () => {
      setSecondsLeft(secondsUntil(expiresAt));
      notifyIfExpired();
    };

    notifyIfExpired();

    const timerId = window.setInterval(check, 1000);
    document.addEventListener('visibilitychange', check);

    return () => {
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', check);
    };
  }, [expiresAt, onExpired]);

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        background: '#fffbeb',
        borderBottom: '1px solid #fcd34d',
        color: '#92400e',
        padding: 'var(--space-3) var(--space-4)',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 'var(--space-4)',
        flexWrap: 'wrap',
        fontSize: '14px',
        fontWeight: 500,
      }}
    >
      <span style={{ textAlign: 'center' }}>
        <b>Time limit recovery session:</b> Only allowed to register new Passkey and revoke old Passkeys, no access to the application.
      </span>
      <span
        style={{
          background: secondsLeft <= 60 ? 'var(--danger)' : '#d97706',
          color: '#ffffff',
          padding: '4px 12px',
          borderRadius: 'var(--radius)',
          fontFamily: 'var(--mono)',
          fontWeight: 700,
        }}
      >
        {formatCountdown(secondsLeft)}
      </span>
    </div>
  );
}

export default function RecoveryRestrictedShell({
  children,
  expiresAt = null,
  onSessionExpired,
}: Props) {
  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', flexDirection: 'column' }}>
      {expiresAt != null && (
        <RecoveryCountdownBanner key={expiresAt} expiresAt={expiresAt} onExpired={onSessionExpired} />
      )}

      <div
        className="page"
        style={{
          maxWidth: '500px',
          width: '100%',
          margin: '0 auto',
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
        }}
      >
        {children}
      </div>
    </div>
  );
}
