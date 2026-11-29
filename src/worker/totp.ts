import { timingSafeEqual } from "./crypto";

// RFC 6238 TOTP: HMAC-SHA1, 6 digits, 30 second step. These are the defaults
// every authenticator app supports.
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
// Accept the previous, current and next step to tolerate clock drift.
const TOTP_WINDOW = 1;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(): Uint8Array<ArrayBuffer> {
  // 160 bits, the RFC 4226 recommended length for HMAC-SHA1.
  return crypto.getRandomValues(new Uint8Array(20));
}

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function otpauthUri(input: { issuer: string; account: string; secret: Uint8Array }): string {
  const label = `${encodeURIComponent(input.issuer)}:${encodeURIComponent(input.account)}`;
  const params = new URLSearchParams({
    secret: base32Encode(input.secret),
    issuer: input.issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params}`;
}

async function hotp(secret: Uint8Array<ArrayBuffer>, counter: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    secret,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const message = new Uint8Array(8);
  new DataView(message.buffer).setBigUint64(0, BigInt(counter));
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  const offset = mac[mac.length - 1] & 0x0f;
  const binary =
    ((mac[offset] & 0x7f) << 24) |
    (mac[offset + 1] << 16) |
    (mac[offset + 2] << 8) |
    mac[offset + 3];
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
}

export async function totpCode(secret: Uint8Array<ArrayBuffer>, step: number): Promise<string> {
  return hotp(secret, step);
}

// Returns the matched step, or null. `lastStep` is the newest step already
// accepted for this user: a step at or below it is rejected, so a code cannot
// be replayed inside its validity window. All window steps are always
// computed and compared, so timing does not reveal which one matched.
export async function verifyTotp(
  secret: Uint8Array<ArrayBuffer>,
  code: unknown,
  nowMs: number,
  lastStep: number | null,
): Promise<number | null> {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const submitted = new TextEncoder().encode(code);
  const current = totpStep(nowMs);
  let matched: number | null = null;
  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step++) {
    const expected = new TextEncoder().encode(await hotp(secret, step));
    const equal = timingSafeEqual(submitted, expected);
    if (equal && (lastStep === null || step > lastStep)) matched = step;
  }
  return matched;
}
