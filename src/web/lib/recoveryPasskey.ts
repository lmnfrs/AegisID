import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';

export type RecoveryPasskeyError = 'expired' | 'bot_check' | 'rate_limited' | 'cancelled' | 'duplicate' | 'failed';

export class RecoveryPasskeyFailure extends Error {
  kind: RecoveryPasskeyError;
  constructor(kind: RecoveryPasskeyError) {
    super(kind);
    this.kind = kind;
  }
}

function classify(status: number): RecoveryPasskeyError {
  if (status === 401) return 'expired';
  if (status === 403) return 'bot_check';
  if (status === 429) return 'rate_limited';
  if (status === 409) return 'duplicate';
  return 'failed';
}

async function post(slug: string, path: string, recoveryToken: string, turnstile: string, body: unknown) {
  const res = await fetch(`/t/${encodeURIComponent(slug)}/api/v1/recover/passkey/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${recoveryToken}`,
      'cf-turnstile-response': turnstile,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new RecoveryPasskeyFailure(classify(res.status));
  return (await res.json()) as Record<string, unknown>;
}

// Registers a new passkey with the recovery token. On success the server has already replaced every
// old credential and ended the user's sessions. Each Turnstile token is single use, one per call.
export async function registerRecoveryPasskey(input: {
  slug: string;
  recoveryToken: string;
  optionsTurnstile: string;
  verifyTurnstile: string;
  nickname: string;
}): Promise<void> {
  const { slug, recoveryToken, nickname } = input;
  const data = await post(slug, 'options', recoveryToken, input.optionsTurnstile, {});
  const optionsJSON = data.options as PublicKeyCredentialCreationOptionsJSON | undefined;
  const challengeId = data.challengeId;
  if (!optionsJSON || typeof challengeId !== 'string') throw new RecoveryPasskeyFailure('failed');

  let response;
  try {
    response = await startRegistration({ optionsJSON });
  } catch (err) {
    if (err instanceof Error && err.name === 'NotAllowedError') throw new RecoveryPasskeyFailure('cancelled');
    if (err instanceof Error && err.name === 'InvalidStateError') throw new RecoveryPasskeyFailure('duplicate');
    throw new RecoveryPasskeyFailure('failed');
  }

  await post(slug, 'verify', recoveryToken, input.verifyTurnstile, { challengeId, response, nickname });
}
