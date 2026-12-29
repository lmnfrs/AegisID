import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';

// Client for /t/:slug/api/v1/enroll (docs/api/v1/enroll/README.md).

export type EnrollmentError =
  | 'unauthorized'
  | 'bot_check'
  | 'rate_limited'
  | 'duplicate'
  | 'conflict'
  | 'invalid'
  | 'cancelled'
  | 'network'
  | 'failed';

export class EnrollmentFailure extends Error {
  kind: EnrollmentError;
  // Server error text, kept for 'conflict' so the user sees the reason.
  serverMessage: string | null;
  constructor(kind: EnrollmentError, serverMessage: string | null = null) {
    super(kind);
    this.kind = kind;
    this.serverMessage = serverMessage;
  }
}

export interface EnrollmentUser {
  username: string;
  fullName: string | null;
  email: string;
}

// token: transaction token, valid for up to 15 minutes. Held in memory only.
export interface EnrollmentSession {
  token: string;
  user: EnrollmentUser;
}

export interface TotpSetup {
  otpauth: string;
  secret: string;
}

export function enrollmentErrorKind(err: unknown): EnrollmentError {
  return err instanceof EnrollmentFailure ? err.kind : 'failed';
}

// Server text for a 'conflict' failure, or null when the UI should use its own message.
export function enrollmentServerMessage(err: unknown): string | null {
  return err instanceof EnrollmentFailure && err.kind === 'conflict' ? err.serverMessage : null;
}

function classify(status: number, serverError: string | null): EnrollmentError {
  if (status === 400) return 'invalid';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'bot_check';
  if (status === 409) return serverError === 'Passkey already registered' ? 'duplicate' : 'conflict';
  if (status === 429) return 'rate_limited';
  return 'failed';
}

async function post(
  slug: string,
  path: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(`/t/${encodeURIComponent(slug)}/api/v1/enroll/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  } catch {
    throw new EnrollmentFailure('network');
  }
  if (!res.ok) {
    const errorBody = (await res.json().catch(() => null)) as { error?: unknown } | null;
    const serverError = typeof errorBody?.error === 'string' ? errorBody.error : null;
    throw new EnrollmentFailure(classify(res.status, serverError), serverError);
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (data?.ok !== true) throw new EnrollmentFailure('failed');
  return data;
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function startEnrollment(
  slug: string,
  linkToken: string,
  turnstileToken: string,
): Promise<EnrollmentSession> {
  const data = await post(slug, 'start', { 'cf-turnstile-response': turnstileToken }, { token: linkToken });
  const user = data.user as EnrollmentUser | undefined;
  if (typeof data.token !== 'string' || typeof user?.username !== 'string' || typeof user.email !== 'string') {
    throw new EnrollmentFailure('failed');
  }
  return { token: data.token, user };
}

// Creates the passkey. The server holds it as pending until completeEnrollment succeeds.
export async function registerEnrollmentPasskey(slug: string, token: string, nickname: string): Promise<TotpSetup> {
  const data = await post(slug, 'passkey/options', bearer(token), {});
  const optionsJSON = data.options as PublicKeyCredentialCreationOptionsJSON | undefined;
  if (!optionsJSON || typeof data.challengeId !== 'string') throw new EnrollmentFailure('failed');

  let response;
  try {
    response = await startRegistration({ optionsJSON });
  } catch (err) {
    if (err instanceof Error && err.name === 'NotAllowedError') throw new EnrollmentFailure('cancelled');
    if (err instanceof Error && err.name === 'InvalidStateError') throw new EnrollmentFailure('duplicate');
    throw new EnrollmentFailure('failed');
  }

  const verified = await post(slug, 'passkey/verify', bearer(token), {
    challengeId: data.challengeId,
    response,
    nickname,
  });
  if (typeof verified.otpauth !== 'string' || typeof verified.secret !== 'string') {
    throw new EnrollmentFailure('failed');
  }
  return { otpauth: verified.otpauth, secret: verified.secret };
}

export async function completeEnrollment(slug: string, token: string, code: string): Promise<void> {
  await post(slug, 'complete', bearer(token), { code });
}
