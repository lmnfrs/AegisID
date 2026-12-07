import { call } from './passkeys';

export interface TotpEnrollment {
  otpauth: string;
  secret: string;
}

// Starts first-time TOTP enrollment. The server stores a fresh pending secret (not active until
// confirmed) and needs an open step-up window: a 403 PasskeyApiError means send the user to /stepup.
// Each call replaces the pending secret, so call it once per setup attempt.
export async function startTotpEnroll(slug: string): Promise<TotpEnrollment> {
  const body = await call(slug, 'POST', '/totp/enroll', {});
  if (typeof body.otpauth !== 'string' || typeof body.secret !== 'string') {
    throw new Error('Invalid enrollment response');
  }
  return { otpauth: body.otpauth, secret: body.secret };
}

export async function confirmTotp(slug: string, code: string): Promise<void> {
  await call(slug, 'POST', '/totp/confirm', { code });
}
