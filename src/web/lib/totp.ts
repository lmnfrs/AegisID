import { call } from './passkeys';

export interface TotpEnrollment {
  attemptId: string;
  otpauth: string;
  secret: string;
}

// Starts setup or replacement with a fresh pending secret. An open step-up window is required.
export async function startTotpEnroll(slug: string): Promise<TotpEnrollment> {
  const body = await call(slug, 'POST', '/totp/enroll', {});
  if (typeof body.attemptId !== 'string' || typeof body.otpauth !== 'string' || typeof body.secret !== 'string') {
    throw new Error('Invalid enrollment response');
  }
  return { attemptId: body.attemptId, otpauth: body.otpauth, secret: body.secret };
}

export async function confirmTotp(slug: string, attemptId: string, code: string): Promise<number> {
  const body = await call(slug, 'POST', '/totp/confirm', { attemptId, code });
  if (typeof body.enrolledAt !== 'number' || !Number.isFinite(body.enrolledAt)) {
    throw new Error('Invalid confirmation response');
  }
  return body.enrolledAt;
}
