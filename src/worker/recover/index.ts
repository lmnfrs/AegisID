import { Hono } from "hono";
import {
  RECOVERY_AUDIENCE,
  RECOVERY_TOKEN_TTL_SECONDS,
  signAccessToken,
} from "../lib/jwt";
import { sha256 } from "../lib/crypto";
import { expectedOrigin } from "../lib/origin";
import { authRateLimit } from "../lib/ratelimit";
import { requireTurnstile } from "../lib/turnstile";
import { verifyTotp } from "../lib/totp";
import { toBytes } from "../lib/webauthn-db";
import {
  createToken,
  decryptUserSecret,
  parseEmail,
  sendMail,
} from "./shared";

// Email recovery. Mounted at /t/:slug/api/v1 by src/worker/index.ts.
//
// - Public: POST /recover/request, POST /recover and POST /email/verify. They run behind
//   authRateLimit and requireTurnstile (ADR 0007). Every failure looks the same, so the
//   response never reveals whether an email or token exists.
// - Session-guarded TOTP enrollment and email change (POST /totp/enroll, /totp/confirm and /email)
//   live in ../dash and use the cookie session.
// - Tokens are random, stored only as SHA-256 hashes in recovery_tokens, single use, and
//   expire after LINK_TTL_MS (see ./shared.ts). The raw token is never logged.

export const recover = new Hono<{ Bindings: Env }>();

const MAX_RECOVERY_ATTEMPTS = 5;
const GENERIC_FAILURE = "Invalid or expired";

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

async function findTenantId(db: D1Database, slug: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT id FROM tenants WHERE slug = ?")
    .bind(slug)
    .first<{ id: string }>();
  return row?.id ?? null;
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
          "AND totp_secret_enc = ? AND totp_enrolled_at IS NOT NULL " +
          "AND (totp_last_step IS NULL OR totp_last_step < ?)",
      )
      .bind(step, row.user_id, tenantId, toBytes(user.totp_secret_enc), step)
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
