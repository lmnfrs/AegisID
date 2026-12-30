import { decryptSecret, randomToken, sha256 } from "../lib/crypto";

// Helpers shared by the recovery routes (recover/index.ts) and the session-guarded dash routes
// (dash/index.ts). Not a router: nothing here is mounted.

const LINK_TTL_MS = 15 * 60 * 1000;
// An assisted recovery request (POST /recover/assisted/request) stays open this long.
export const RECOVERY_REQUEST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAIL_FROM = "AegisID <aegis@lmnfrs.org>";
// Same character classes as the dev email route, with a 254 character cap applied below.
const EMAIL_PATTERN = /^[^\s@,;<>()[\]\\":]+@[^\s@,;<>()[\]\\":]+\.[^\s@,;<>()[\]\\":]+$/;

// D1 returns BLOBs as ArrayBuffer or number[] depending on the runtime.
function toBytes(value: unknown): Uint8Array<ArrayBuffer> {
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(
      value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer,
    );
  }
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  throw new Error("Unexpected BLOB value from D1");
}

// Lowercased and trimmed, one plain address, at most 254 characters.
export function parseEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
}

// Secret ciphertext is bound to its row, so it cannot be moved to another user or tenant.
export function secretAad(tenantId: string, userId: string): string {
  return `${tenantId}:${userId}`;
}

// Drops expired tokens, then stores a new hashed token. Returns the raw token, which the caller
// must send to the user and never store or log.
export async function createToken(
  db: D1Database,
  tenantId: string,
  userId: string,
  kind: "recover" | "verify_email",
  email: string | null,
): Promise<string> {
  const now = Date.now();
  const token = randomToken();
  await db.batch([
    db.prepare("DELETE FROM recovery_tokens WHERE expires_at <= ?").bind(now),
    db
      .prepare(
        "INSERT INTO recovery_tokens (id, tenant_id, user_id, token_hash, kind, email, attempts, expires_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
      )
      .bind(
        crypto.randomUUID(),
        tenantId,
        userId,
        await sha256(token),
        kind,
        email,
        now + LINK_TTL_MS,
      ),
  ]);
  return token;
}

export async function sendMail(
  env: Env,
  to: string,
  subject: string,
  text: string,
  link?: string,
): Promise<void> {
  const html = link
    ? `<p>${text}</p><p><a href="${link}">${link}</a></p>`
    : `<p>${text}</p>`;
  await env.EMAIL.send({
    to,
    from: MAIL_FROM,
    subject,
    text: link ? `${text}\n\n${link}` : text,
    html,
  });
}

export async function decryptUserSecret(
  env: Env,
  tenantId: string,
  userId: string,
  blob: unknown,
): Promise<Uint8Array<ArrayBuffer>> {
  return decryptSecret(env, toBytes(blob), secretAad(tenantId, userId));
}
