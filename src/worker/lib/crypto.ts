// Small Web Crypto helpers for recovery: hashing, random tokens, constant-time
// compare, and AES-GCM encryption of TOTP secrets.

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(input)) throw new Error("Invalid base64url");
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

export async function sha256(input: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input)));
}

// 32 random bytes as base64url. Only its SHA-256 hash is ever stored.
export function randomToken(): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
}

// Constant-time for equal lengths. Length itself is not secret here.
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const AES_GCM = "AES-GCM";
const IV_BYTES = 12;

// TOTP_ENC_KEY: 32 random bytes, base64url. Bad config throws; callers must not swallow it.
async function importEncryptionKey(env: Env): Promise<CryptoKey> {
  const raw = base64UrlDecode(env.TOTP_ENC_KEY ?? "");
  if (raw.length !== 32) throw new Error("TOTP_ENC_KEY must be 32 bytes, base64url");
  return crypto.subtle.importKey("raw", raw, AES_GCM, false, ["encrypt", "decrypt"]);
}

// Output is iv || ciphertext+tag. `aad` binds the ciphertext to its owner
// (tenant and user), so a stolen blob cannot be moved to another row.
export async function encryptSecret(
  env: Env,
  plaintext: Uint8Array<ArrayBuffer>,
  aad: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await importEncryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: AES_GCM, iv, additionalData: new TextEncoder().encode(aad) },
      key,
      plaintext,
    ),
  );
  const out = new Uint8Array(IV_BYTES + ciphertext.length);
  out.set(iv);
  out.set(ciphertext, IV_BYTES);
  return out;
}

export async function decryptSecret(
  env: Env,
  blob: Uint8Array<ArrayBuffer>,
  aad: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await importEncryptionKey(env);
  const iv = blob.slice(0, IV_BYTES);
  const ciphertext = blob.slice(IV_BYTES);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: AES_GCM, iv, additionalData: new TextEncoder().encode(aad) },
      key,
      ciphertext,
    ),
  );
}
