import { useEffect, useImperativeHandle, useRef } from 'react';
import type { Ref } from 'react';
import { TURNSTILE_SITE_KEY, loadTurnstile } from '../lib/turnstile';
import type { TurnstileApi } from '../lib/turnstile';

export interface TurnstileHandle {
  // Resets the widget so it can issue a fresh token. Tokens are single use.
  reset: () => void;
}

interface TurnstileProps {
  action: string;
  onToken: (token: string) => void;
  onError?: () => void;
  onExpired?: () => void;
  ref?: Ref<TurnstileHandle>;
}

export default function Turnstile({ action, onToken, onError, onExpired, ref }: TurnstileProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<TurnstileApi | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  // Read at call time so the widget always uses the latest handlers from the parent.
  const callbacksRef = useRef({ onToken, onError, onExpired });

  useEffect(() => {
    callbacksRef.current = { onToken, onError, onExpired };
  });

  useImperativeHandle(
    ref,
    () => ({
      reset() {
        const api = apiRef.current;
        const widgetId = widgetIdRef.current;
        if (api && widgetId !== null) api.reset(widgetId);
      },
    }),
    []
  );

  useEffect(() => {
    // StrictMode runs this effect twice. The first run is cancelled before its load resolves,
    // so only one widget is rendered per mount.
    let cancelled = false;

    loadTurnstile()
      .then((api) => {
        const container = containerRef.current;
        if (cancelled || !container || widgetIdRef.current !== null) return;
        apiRef.current = api;
        widgetIdRef.current = api.render(container, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          callback: (token) => callbacksRef.current.onToken(token),
          'error-callback': () => callbacksRef.current.onError?.(),
          'expired-callback': () => callbacksRef.current.onExpired?.(),
        });
      })
      .catch(() => {
        if (!cancelled) callbacksRef.current.onError?.();
      });

    return () => {
      cancelled = true;
      const api = apiRef.current;
      const widgetId = widgetIdRef.current;
      apiRef.current = null;
      widgetIdRef.current = null;
      if (api && widgetId !== null) api.remove(widgetId);
    };
  }, [action]);

  return <div ref={containerRef} />;
}
