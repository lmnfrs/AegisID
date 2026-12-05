import { Hono } from "hono";
import { requireSession } from "../lib/session";
import {
  RECOVERY_AUDIENCE,
  RECOVERY_TOKEN_TTL_SECONDS,
  signAccessToken,
} from "../lib/jwt";
import { decryptSecret, encryptSecret, randomToken, sha256 } from "../lib/crypto";
import { expectedOrigin } from "../lib/origin";
import { authRateLimit } from "../lib/ratelimit";
import { requireTurnstile } from "../lib/turnstile";
import {
  base32Encode,
  generateTotpSecret,
  otpauthUri,
  verifyTotp,
} from "../lib/totp";

// Email recovery and TOTP enrollment. Mounted at /t/:slug/api/v1 by src/worker/index.ts.
//
// - Public: POST /recover/request, POST /recover and POST /email/verify. They run behind
//   authRateLimit and requireTurnstile (ADR 0007). Every failure looks the same, so the
//   response never reveals whether an email or token exists.
// - Authed (dashboard token): POST /totp/enroll, /totp/confirm and /email.
// - Tokens are random, stored only as SHA-256 hashes in recovery_tokens, single use, and
//   expire after LINK_TTL_MS. The raw token is never logged.

export const recover = new Hono<{ Bindings: Env }>();

const LINK_TTL_MS = 15 * 60 * 1000;
const MAX_RECOVERY_ATTEMPTS = 5;
const MAIL_FROM = "AegisID <aegis@lmnfrs.org>";
// Same character classes as the dev email route, with a 254 character cap applied below.
const EMAIL_PATTERN = /^[^\s@,;<>()[\]\\":]+@[^\s@,;<>()[\]\\":]+\.[^\s@,;<>()[\]\\":]+$/;
const GENERIC_FAILURE = "Invalid or expired";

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

function validSlug(slug: string): boolean {
  return /^[a-z0-9-]{1,63}$/.test(slug);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  return isObject(body) ? body : {};
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Lowercased and trimmed, one plain address, at most 254 characters.
function parseEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
}

// Secret ciphertext is bound to its row, so it cannot be moved to another user or tenant.
function secretAad(tenantId: string, userId: string): string {
  return `${tenantId}:${userId}`;
}

async function findTenantId(db: D1Database, slug: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT id FROM tenants WHERE slug = ?")
    .bind(slug)
    .first<{ id: string }>();
  return row?.id ?? null;
}

// Drops expired tokens, then stores a new hashed token. Returns the raw token, which the caller
// must send to the user and never store or log.
async function createToken(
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

async function sendMail(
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

async function decryptUserSecret(
  env: Env,
  tenantId: string,
  userId: string,
  blob: unknown,
): Promise<Uint8Array<ArrayBuffer>> {
  return decryptSecret(env, toBytes(blob), secretAad(tenantId, userId));
}

// Public: always 200 {ok:true} once the body is valid, whether or not an account matched.
recover.post("/recover/request", authRateLimit, requireTurnstile("recover_request"), async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);

  const body = await readBody(c.req.raw);
  const email = parseEmail(body.email);
  if (!email) return c.json({ ok: false, error: "A valid email is required" }, 400);

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    const origin = expectedOrigin(c.env.RP_ORIGIN, c.req.url);
    // An unresolved wildcard origin would produce a dead link, so nothing is sent.
    if (tenantId && !origin.includes("*")) {
      const user = await c.env.DB
        .prepare(
          "SELECT id FROM users WHERE tenant_id = ? AND email = ? " +
            "AND email_verified_at IS NOT NULL AND totp_enrolled_at IS NOT NULL",
        )
        .bind(tenantId, email)
        .first<{ id: string }>();
      if (user) {
        const token = await createToken(c.env.DB, tenantId, user.id, "recover", null);
        await sendMail(
          c.env,
          email,
          "Recover your account",
          "Use this link within 15 minutes to recover your account.",
          `${origin}/t/${slug}/recovery#token=${token}`,
        );
      }
    }
  } catch (error) {
    // Logged without the token or the address. The response stays the same.
    console.error(JSON.stringify({ msg: "recovery request failed", error: errorMessage(error) }));
  }
  return c.json({ ok: true });
});

// Public: one generic 400 for every failure. Success returns a short-lived token that is
// only valid for registering a passkey.
recover.post("/recover", authRateLimit, requireTurnstile("recover"), async (c) => {
  const fail = () => c.json({ ok: false, error: GENERIC_FAILURE }, 400);

  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return fail();

  const body = await readBody(c.req.raw);
  if (typeof body.token !== "string") return fail();

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return fail();

    const row = await c.env.DB
      .prepare(
        "SELECT id, user_id FROM recovery_tokens " +
          "WHERE token_hash = ? AND kind = 'recover' AND tenant_id = ? AND expires_at > ?",
      )
      .bind(await sha256(body.token), tenantId, Date.now())
      .first<{ id: string; user_id: string }>();
    if (!row) return fail();

    // Count the attempt before checking the code. Too many attempts burns the token.
    const attempts = await c.env.DB
      .prepare("UPDATE recovery_tokens SET attempts = attempts + 1 WHERE id = ? RETURNING attempts")
      .bind(row.id)
      .first<{ attempts: number }>();
    if (!attempts || attempts.attempts > MAX_RECOVERY_ATTEMPTS) {
      await c.env.DB.prepare("DELETE FROM recovery_tokens WHERE id = ?").bind(row.id).run();
      return fail();
    }

    const user = await c.env.DB
      .prepare(
        "SELECT username, email, totp_secret_enc, totp_last_step FROM users " +
          "WHERE tenant_id = ? AND id = ? AND totp_enrolled_at IS NOT NULL",
      )
      .bind(tenantId, row.user_id)
      .first<{
        username: string;
        email: string | null;
        totp_secret_enc: unknown;
        totp_last_step: number | null;
      }>();
    if (!user || !user.totp_secret_enc) return fail();

    const secret = await decryptUserSecret(c.env, tenantId, row.user_id, user.totp_secret_enc);
    const step = await verifyTotp(secret, body.code, Date.now(), user.totp_last_step);
    if (step === null) return fail();

    // Conditional on the last accepted step, so two concurrent requests with the same
    // code cannot both succeed.
    const advanced = await c.env.DB
      .prepare(
        "UPDATE users SET totp_last_step = ? WHERE id = ? AND tenant_id = ? " +
          "AND (totp_last_step IS NULL OR totp_last_step < ?)",
      )
      .bind(step, row.user_id, tenantId, step)
      .run();
    if (advanced.meta.changes !== 1) return fail();

    await c.env.DB.prepare("DELETE FROM recovery_tokens WHERE id = ?").bind(row.id).run();

    const origin = expectedOrigin(c.env.RP_ORIGIN, c.req.url);
    const { token, expiresAt } = await signAccessToken(c.env, {
      issuer: `${origin}/t/${slug}`,
      audience: RECOVERY_AUDIENCE,
      userId: row.user_id,
      username: user.username,
      ttlSeconds: RECOVERY_TOKEN_TTL_SECONDS,
      scope: "register_passkey",
    });

    if (user.email) {
      try {
        await sendMail(
          c.env,
          user.email,
          "Account recovery was used",
          "A recovery sign-in was just completed for your account. If this was not you, contact your administrator right away.",
        );
      } catch (error) {
        console.error(JSON.stringify({ msg: "recovery notice failed", error: errorMessage(error) }));
      }
    }

    return c.json({ ok: true, token, expiresAt });
  } catch (error) {
    console.error(JSON.stringify({ msg: "recovery failed", error: errorMessage(error) }));
    return fail();
  }
});

// Authed: starts TOTP enrollment. Generates a fresh secret, stored encrypted and not yet active.
recover.post("/totp/enroll", authRateLimit, requireSession, async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);
  const session = c.get("session");

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json({ ok: false, error: "Unknown tenant" }, 404);

    const user = await c.env.DB
      .prepare("SELECT username, totp_enrolled_at FROM users WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, session.userId)
      .first<{ username: string; totp_enrolled_at: number | null }>();
    if (!user) return c.json({ ok: false, error: "Unknown user" }, 404);
    if (user.totp_enrolled_at !== null) {
      return c.json({ ok: false, error: "TOTP is already enrolled" }, 409);
    }

    const secret = generateTotpSecret();
    const encrypted = await encryptSecret(c.env, secret, secretAad(tenantId, session.userId));
    await c.env.DB
      .prepare(
        "UPDATE users SET totp_secret_enc = ? WHERE tenant_id = ? AND id = ? AND totp_enrolled_at IS NULL",
      )
      .bind(encrypted, tenantId, session.userId)
      .run();

    // The response carries the plaintext TOTP secret, so it must never be cached.
    return c.json(
      {
        ok: true,
        otpauth: otpauthUri({ issuer: c.env.RP_NAME, account: user.username, secret }),
        secret: base32Encode(secret),
      },
      200,
      { "Cache-Control": "no-store", Pragma: "no-cache" },
    );
  } catch (error) {
    return c.json({ ok: false, error: errorMessage(error) }, 500);
  }
});

// Authed: confirms enrollment with a code from the authenticator app.
recover.post("/totp/confirm", authRateLimit, requireSession, async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);
  const session = c.get("session");
  const body = await readBody(c.req.raw);

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json({ ok: false, error: "Unknown tenant" }, 404);

    const user = await c.env.DB
      .prepare("SELECT totp_secret_enc, totp_enrolled_at FROM users WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, session.userId)
      .first<{ totp_secret_enc: unknown; totp_enrolled_at: number | null }>();
    if (!user) return c.json({ ok: false, error: "Unknown user" }, 404);
    if (user.totp_enrolled_at !== null) {
      return c.json({ ok: false, error: "TOTP is already enrolled" }, 409);
    }
    if (!user.totp_secret_enc) {
      return c.json({ ok: false, error: "Start TOTP enrollment first" }, 400);
    }

    const secret = await decryptUserSecret(c.env, tenantId, session.userId, user.totp_secret_enc);
    const step = await verifyTotp(secret, body.code, Date.now(), null);
    if (step === null) return c.json({ ok: false, error: "Invalid code" }, 400);

    const now = Date.now();
    const updated = await c.env.DB
      .prepare(
        "UPDATE users SET totp_enrolled_at = ?, totp_last_step = ? " +
          "WHERE tenant_id = ? AND id = ? AND totp_enrolled_at IS NULL",
      )
      .bind(now, step, tenantId, session.userId)
      .run();
    if (updated.meta.changes !== 1) {
      return c.json({ ok: false, error: "TOTP is already enrolled" }, 409);
    }
    return c.json({ ok: true });
  } catch (error) {
    return c.json({ ok: false, error: errorMessage(error) }, 500);
  }
});

// Authed: sends a verification link to a new address. users.email is not changed until
// the link is used.
recover.post("/email", authRateLimit, requireSession, async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);
  const session = c.get("session");

  const body = await readBody(c.req.raw);
  const email = parseEmail(body.email);
  if (!email) return c.json({ ok: false, error: "A valid email is required" }, 400);

  const origin = expectedOrigin(c.env.RP_ORIGIN, c.req.url);
  if (origin.includes("*")) {
    return c.json({ ok: false, error: "Email links are unavailable for this origin" }, 503);
  }

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json({ ok: false, error: "Unknown tenant" }, 404);

    const taken = await c.env.DB
      .prepare("SELECT id FROM users WHERE tenant_id = ? AND email = ? AND id <> ?")
      .bind(tenantId, email, session.userId)
      .first<{ id: string }>();
    // Generic message, so this does not confirm which addresses are registered.
    if (taken) return c.json({ ok: false, error: "This email cannot be used" }, 409);

    const token = await createToken(c.env.DB, tenantId, session.userId, "verify_email", email);
    await sendMail(
      c.env,
      email,
      "Verify your email",
      "Use this link within 15 minutes to verify your email address.",
      `${origin}/t/${slug}/verify-email#token=${token}`,
    );
    return c.json({ ok: true });
  } catch (error) {
    return c.json({ ok: false, error: errorMessage(error) }, 500);
  }
});

// Public: consumes an email verification link and sets users.email. The emailed link token
// alone authorizes this. Possession of the link proves ownership of the mailbox, because the
// link is only sent to the address being verified. The token is single use and bound to one
// user and one address.
recover.post("/email/verify", authRateLimit, requireTurnstile("email_verify"), async (c) => {
  const fail = () => c.json({ ok: false, error: GENERIC_FAILURE }, 400);

  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);

  const body = await readBody(c.req.raw);
  if (typeof body.token !== "string") return fail();

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json({ ok: false, error: "Unknown tenant" }, 404);

    // Deleted on match, so the link works once. Kind and tenant are checked in the same
    // statement. The user comes from the token row, not from the caller.
    const row = await c.env.DB
      .prepare(
        "DELETE FROM recovery_tokens WHERE token_hash = ? AND kind = 'verify_email' " +
          "AND tenant_id = ? RETURNING user_id, email, expires_at",
      )
      .bind(await sha256(body.token), tenantId)
      .first<{ user_id: string; email: string | null; expires_at: number }>();
    if (!row || !row.email || row.expires_at <= Date.now()) return fail();

    try {
      const updated = await c.env.DB
        .prepare("UPDATE users SET email = ?, email_verified_at = ? WHERE tenant_id = ? AND id = ?")
        .bind(row.email, Date.now(), tenantId, row.user_id)
        .run();
      if (updated.meta.changes !== 1) return fail();
    } catch (error) {
      // The unique index on (tenant_id, email) rejects an address another user already holds.
      if (/UNIQUE constraint failed/.test(errorMessage(error))) {
        return c.json({ ok: false, error: "This email cannot be used" }, 409);
      }
      throw error;
    }
    return c.json({ ok: true });
  } catch (error) {
    console.error(JSON.stringify({ msg: "email verify failed", error: errorMessage(error) }));
    return fail();
  }
});
