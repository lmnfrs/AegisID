import { useCallback, useEffect, useState } from 'react';
import { tenantPathFor } from '../lib/tenantPath';

export type Me = {
  userId: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  username: string;
  email: string | null;
  emailVerified: boolean;
  totpEnrolled: boolean;
  totpEnrolledAt: number | null;
  role: 'user' | 'admin';
  fullName: string | null;
  accountStatus: 'active' | 'pending_enrollment' | null;
  tenantDescription: string | null;
  tenantStatus: 'active' | 'inactive' | null;
  lastSession: {
    createdAt: number;
    serviceName: string | null;
    country: string | null;
    passkeyName: string | null;
    authenticatorAttachment: 'platform' | 'cross-platform' | null;
  } | null;
};

export type MeStatus = 'loading' | 'authed' | 'anon' | 'error';

export interface UseMeResult {
  status: MeStatus;
  me: Me | null;
  refresh: () => void;
}

type Settled = { status: Exclude<MeStatus, 'loading'>; me: Me | null };

function parseLastSession(value: unknown): Me['lastSession'] {
  if (!value || typeof value !== 'object') return null;
  const session = value as Record<string, unknown>;
  if (typeof session.createdAt !== 'number' || !Number.isFinite(session.createdAt)) return null;
  return {
    createdAt: session.createdAt,
    serviceName: typeof session.serviceName === 'string' ? session.serviceName : null,
    country: typeof session.country === 'string' ? session.country : null,
    passkeyName: typeof session.passkeyName === 'string' ? session.passkeyName : null,
    authenticatorAttachment:
      session.authenticatorAttachment === 'platform' || session.authenticatorAttachment === 'cross-platform'
        ? session.authenticatorAttachment
        : null,
  };
}

// Reads the server session for one tenant. The session cookie is scoped to /t/<slug>, so each tenant
// has its own answer. Results are tagged with the slug and attempt they belong to, so a value from a
// previous tenant is never returned for the current one.
export function useMe(slug: string | undefined): UseMeResult {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{ key: string; value: Settled } | null>(null);

  const key = `${slug ?? ''}#${attempt}`;

  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    const requestKey = `${slug}#${attempt}`;

    const run = async () => {
      let value: Settled;
      try {
        const res = await fetch(tenantPathFor(slug, '/api/v1/dash/me'), {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (res.status === 401) {
          value = { status: 'anon', me: null };
        } else if (!res.ok) {
          value = { status: 'error', me: null };
        } else {
          const body = (await res.json().catch(() => null)) as Partial<Me> & { ok?: boolean } | null;
          if (
            body?.ok === true &&
            typeof body.username === 'string' &&
            typeof body.userId === 'string' &&
            typeof body.tenantId === 'string' &&
            typeof body.tenantName === 'string' &&
            typeof body.tenantSlug === 'string'
          ) {
            value = {
              status: 'authed',
              me: {
                userId: body.userId,
                tenantId: body.tenantId,
                tenantName: body.tenantName,
                tenantSlug: body.tenantSlug,
                username: body.username,
                email: typeof body.email === 'string' ? body.email : null,
                emailVerified: body.emailVerified === true,
                totpEnrolled: body.totpEnrolled === true,
                totpEnrolledAt:
                  typeof body.totpEnrolledAt === 'number' && Number.isFinite(body.totpEnrolledAt)
                    ? body.totpEnrolledAt
                    : null,
                role: body.role === 'admin' ? 'admin' : 'user',
                fullName: typeof body.fullName === 'string' && body.fullName.trim() ? body.fullName : null,
                accountStatus:
                  body.accountStatus === 'active' || body.accountStatus === 'pending_enrollment'
                    ? body.accountStatus
                    : null,
                tenantDescription:
                  typeof body.tenantDescription === 'string' && body.tenantDescription.trim()
                    ? body.tenantDescription
                    : null,
                tenantStatus:
                  body.tenantStatus === 'active' || body.tenantStatus === 'inactive'
                    ? body.tenantStatus
                    : null,
                lastSession: parseLastSession(body.lastSession),
              },
            };
          } else {
            value = { status: 'error', me: null };
          }
        }
      } catch {
        if (controller.signal.aborted) return;
        value = { status: 'error', me: null };
      }
      if (controller.signal.aborted) return;
      setSettled({ key: requestKey, value });
    };

    void run();
    return () => controller.abort();
  }, [slug, attempt]);

  const refresh = useCallback(() => setAttempt((n) => n + 1), []);

  if (!slug) return { status: 'anon', me: null, refresh };
  if (!settled || settled.key !== key) return { status: 'loading', me: null, refresh };
  return { status: settled.value.status, me: settled.value.me, refresh };
}
