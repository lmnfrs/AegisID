import { Hono } from "hono";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import {
  RECOVERY_AUDIENCE,
  RECOVERY_TOKEN_TTL_SECONDS,
  signAccessToken,
} from "../lib/jwt";
import { sha256 } from "../lib/crypto";
import { expectedOrigin } from "../lib/origin";
import { passkeyLabel } from "../lib/passkey-label";
import { authRateLimit } from "../lib/ratelimit";
import { requestDetails } from "../lib/request-details";
import { requireToken } from "../lib/auth";
import { requireTurnstile } from "../lib/turnstile";
import { verifyTotp } from "../lib/totp";
import {
  credentialsOf,
  saveChallenge,
  takeChallenge,
  toBytes,
} from "../lib/webauthn-db";
import {
  RECOVERY_REQUEST_TTL_MS,
  createToken,
  decryptUserSecret,
  parseEmail,
  sendMail,
} from "./shared";

// Email recovery. Mounted at /t/:slug/api/v1 by src/worker/index.ts.
//
// - Public: POST /recover/request, POST /recover/assisted/request (rate limit and Turnstile,
//   always the same reply for a valid address, stores a request for admins), POST /recover,
//   POST /recover/assisted (admin-issued link, ADR 0011) and POST /email/verify. They run behind
//   authRateLimit and requireTurnstile (ADR 0007). Every failure looks the same, so the
//   response never reveals whether an email or token exists.
// - Session-guarded TOTP enrollment and email change (POST /totp/enroll, /totp/confirm and /email)
//   live in ../dash and use the cookie session.
// - Tokens are random, stored only as SHA-256 hashes in recovery_tokens, single use, and
//   expire after LINK_TTL_MS (see ./shared.ts). The raw token is never logged.

export const recover = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
const MAX_RECOVERY_ATTEMPTS = 5;
const GENERIC_FAILURE = "Invalid or expired";

// Set before the other middleware, so rate limit, Turnstile and token refusals carry it too.
for (const path of ["/recover/*", "/email/verify"]) {
  recover.use(path, async (c, next) => {
    for (const [name, value] of Object.entries(NO_STORE)) c.header(name, value);
    await next();
  });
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

async function findTenantId(db: D1Database, slug: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT id FROM tenants WHERE slug = ?")
    .bind(slug)
    .first<{ id: string }>();
  return row?.id ?? null;
}

// The JWT alone cannot be revoked. The grant row makes it single use: the passkey replacement
// below only succeeds while this row exists, and deletes it. Returns null when the assisted
// recovery was cancelled in the meantime, so no grant was stored.
async function issueRecoveryGrant(
  env: Env,
  input: {
    issuer: string;
    tenantId: string;
    userId: string;
    username: string;
    assistedRecoveryId: string | null;
  },
): Promise<{ token: string; expiresAt: number } | null> {
  const { tenantId, userId, assistedRecoveryId } = input;
  const { token, expiresAt, jti } = await signAccessToken(env, {
    issuer: input.issuer,
    audience: RECOVERY_AUDIENCE,
    userId,
    username: input.username,
    ttlSeconds: RECOVERY_TOKEN_TTL_SECONDS,
    scope: "register_passkey",
  });

  const [, inserted] = await env.DB.batch([
    env.DB.prepare("DELETE FROM recovery_grants WHERE expires_at <= ?").bind(Date.now()),
    env.DB
      .prepare(
        "INSERT INTO recovery_grants (jti, tenant_id, user_id, expires_at, assisted_recovery_id) " +
          "SELECT ?, ?, ?, ?, ? WHERE ? IS NULL OR EXISTS (SELECT 1 FROM assisted_recoveries " +
          "WHERE id = ? AND tenant_id = ? AND user_id = ? AND cancelled_at IS NULL)",
      )
      .bind(jti, tenantId, userId, expiresAt, assistedRecoveryId,
        assistedRecoveryId, assistedRecoveryId, tenantId, userId),
  ]);
  return inserted.meta.changes === 1 ? { token, expiresAt } : null;
}

async function sendRecoveryNotice(env: Env, email: string | null): Promise<void> {
  if (!email) return;
  try {
    await sendMail(
      env,
      email,
      "Account recovery was used",
      "A recovery sign-in was just completed for your account. If this was not you, contact your administrator right away.",
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "recovery notice failed", error: errorMessage(error) }));
  }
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
            "AND email_verified_at IS NOT NULL AND totp_enrolled_at IS NOT NULL AND status = 'active'",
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

// Public: asks an admin to start an assisted recovery. The request grants no access. Replies are
// identical for every valid address, so the response never reveals whether an account matched.
// An open request is not extended: a newer one only replaces it after RECOVERY_REQUEST_TTL_MS.
recover.post(
  "/recover/assisted/request",
  authRateLimit,
  requireTurnstile("recover_assisted_request"),
  async (c) => {
    const slug = c.req.param("slug") ?? "";
    if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);

    const body = await readBody(c.req.raw);
    const email = parseEmail(body.email);
    if (!email) return c.json({ ok: false, error: "A valid email is required" }, 400);

    try {
      const tenantId = await findTenantId(c.env.DB, slug);
      if (tenantId) {
        const now = Date.now();
        await c.env.DB
          .prepare(
            "INSERT INTO recovery_requests (id, tenant_id, user_id, created_at) " +
              "SELECT ?, u.tenant_id, u.id, ? FROM users u " +
              "WHERE u.tenant_id = ? AND u.email = ? AND u.status = 'active' AND u.email_verified_at IS NOT NULL " +
              "AND EXISTS (SELECT 1 FROM credentials c WHERE c.tenant_id = u.tenant_id AND c.user_id = u.id) " +
              "ON CONFLICT (tenant_id, user_id) DO UPDATE SET id = excluded.id, created_at = excluded.created_at " +
              "WHERE recovery_requests.created_at <= ?",
          )
          .bind(crypto.randomUUID(), now, tenantId, email, now - RECOVERY_REQUEST_TTL_MS)
          .run();
      }
    } catch (error) {
      // Logged without the address. The response stays the same.
      console.error(JSON.stringify({ msg: "assisted recovery request failed", error: errorMessage(error) }));
    }
    return c.json({ ok: true });
  },
);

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

    // An unresolved wildcard origin would put `*` in the token issuer. Fail before any attempt is spent.
    const origin = expectedOrigin(c.env.RP_ORIGIN, c.req.url);
    if (origin.includes("*")) return fail();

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
          "WHERE tenant_id = ? AND id = ? AND totp_enrolled_at IS NOT NULL AND status = 'active'",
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
          "AND totp_secret_enc = ? AND totp_enrolled_at IS NOT NULL AND status = 'active' " +
          "AND (totp_last_step IS NULL OR totp_last_step < ?)",
      )
      .bind(step, row.user_id, tenantId, toBytes(user.totp_secret_enc), step)
      .run();
    if (advanced.meta.changes !== 1) return fail();

    await c.env.DB.prepare("DELETE FROM recovery_tokens WHERE id = ?").bind(row.id).run();

    const grant = await issueRecoveryGrant(c.env, {
      issuer: `${origin}/t/${slug}`,
      tenantId,
      userId: row.user_id,
      username: user.username,
      assistedRecoveryId: null,
    });
    if (!grant) return fail();
    const { token, expiresAt } = grant;

    await sendRecoveryNotice(c.env, user.email);

    return c.json({ ok: true, token, expiresAt });
  } catch (error) {
    console.error(JSON.stringify({ msg: "recovery failed", error: errorMessage(error) }));
    return fail();
  }
});

const NICKNAME_MAX = 64;

// Public: exchanges an admin-issued link (ADR 0011) for the same recovery token as POST /recover,
// without TOTP. One generic 400 for every token failure.
recover.post("/recover/assisted", authRateLimit, requireTurnstile("recover_assisted"), async (c) => {
  const fail = () => c.json({ ok: false, error: GENERIC_FAILURE }, 400, NO_STORE);

  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return fail();

  const body = await readBody(c.req.raw);
  if (typeof body.token !== "string") return fail();

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return fail();

    // As in POST /recover: fail before the link is spent.
    const origin = expectedOrigin(c.env.RP_ORIGIN, c.req.url);
    if (origin.includes("*")) return fail();

    // One conditional update, so two requests cannot both open the same link.
    const now = Date.now();
    const row = await c.env.DB
      .prepare(
        "UPDATE assisted_recoveries SET opened_at = ? WHERE token_hash = ? AND tenant_id = ? " +
          "AND expires_at > ? AND opened_at IS NULL AND completed_at IS NULL AND cancelled_at IS NULL " +
          "AND EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = assisted_recoveries.tenant_id " +
          "AND u.id = assisted_recoveries.user_id AND u.status = 'active' AND u.email_verified_at IS NOT NULL) " +
          "RETURNING id, user_id",
      )
      .bind(now, await sha256(body.token), tenantId, now)
      .first<{ id: string; user_id: string }>();
    if (!row) return fail();

    const user = await c.env.DB
      .prepare("SELECT username, email FROM users WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, row.user_id)
      .first<{ username: string; email: string | null }>();
    if (!user) return fail();

    const grant = await issueRecoveryGrant(c.env, {
      issuer: `${origin}/t/${slug}`,
      tenantId,
      userId: row.user_id,
      username: user.username,
      assistedRecoveryId: row.id,
    });
    if (!grant) return fail();

    await sendRecoveryNotice(c.env, user.email);

    return c.json({ ok: true, token: grant.token, expiresAt: grant.expiresAt }, 200, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "assisted recovery failed", error: errorMessage(error) }));
    return fail();
  }
});

// Recovery passkey registration. Authorized by the recovery JWT from POST /recover or
// POST /recover/assisted (Bearer), never by a cookie. The JWT must name a live row in
// recovery_grants for this tenant and user.
const recoveryToken = requireToken(RECOVERY_AUDIENCE, "register_passkey");

function grantIsLive(db: D1Database, jti: string, tenantId: string, userId: string) {
  return db
    .prepare(
      "SELECT 1 AS live FROM recovery_grants g WHERE g.jti = ? AND g.tenant_id = ? AND g.user_id = ? " +
        "AND g.expires_at > ? AND NOT EXISTS (SELECT 1 FROM assisted_recoveries r " +
        "WHERE r.id = g.assisted_recovery_id AND r.cancelled_at IS NOT NULL) " +
        "AND EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = g.tenant_id AND u.id = g.user_id AND u.status = 'active')",
    )
    .bind(jti, tenantId, userId, Date.now())
    .first();
}

recover.post(
  "/recover/passkey/options",
  authRateLimit,
  requireTurnstile("recover_passkey_options"),
  recoveryToken,
  async (c) => {
    const unauthorized = () => c.json({ ok: false, error: "Unauthorized" }, 401, NO_STORE);
    const slug = c.req.param("slug") ?? "";
    if (!validSlug(slug)) return unauthorized();
    const claims = c.get("claims");

    try {
      const tenantId = await findTenantId(c.env.DB, slug);
      if (!tenantId || !(await grantIsLive(c.env.DB, claims.jti, tenantId, claims.sub))) return unauthorized();

      const user = await c.env.DB
        .prepare(
          "SELECT u.username, u.user_handle, t.name AS tenant_name FROM users u " +
            "JOIN tenants t ON t.id = u.tenant_id WHERE u.tenant_id = ? AND u.id = ?",
        )
        .bind(tenantId, claims.sub)
        .first<{ username: string; user_handle: unknown; tenant_name: string }>();
      if (!user) return unauthorized();

      // Old credentials stay excluded: a lost authenticator cannot be re-added as the new one.
      const existing = await credentialsOf(c.env.DB, tenantId, claims.sub);
      const options = await generateRegistrationOptions({
        rpName: c.env.RP_NAME,
        rpID: c.env.RP_ID,
        userName: passkeyLabel(user.username, user.tenant_name),
        userDisplayName: passkeyLabel(user.username, user.tenant_name),
        userID: toBytes(user.user_handle),
        attestationType: "none",
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        excludeCredentials: existing,
      });
      const challengeId = await saveChallenge(c.env.DB, tenantId, options.challenge, "register", claims.sub);
      return c.json({ ok: true, challengeId, options }, 200, NO_STORE);
    } catch (error) {
      console.error(JSON.stringify({ msg: "recovery passkey options failed", error: errorMessage(error) }));
      return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
    }
  },
);

// Registers the new passkey and retires everything else in ONE batch: the insert only happens
// while the grant is live, and the deletes only happen once the new credential exists. A replayed
// or raced token inserts nothing and changes nothing. A grant from an assisted recovery also
// removes TOTP and the user's other grants, and completes that recovery.
recover.post(
  "/recover/passkey/verify",
  authRateLimit,
  requireTurnstile("recover_passkey_verify"),
  recoveryToken,
  async (c) => {
    const unauthorized = () => c.json({ ok: false, error: "Unauthorized" }, 401, NO_STORE);
    const slug = c.req.param("slug") ?? "";
    if (!validSlug(slug)) return unauthorized();
    const claims = c.get("claims");

    const body = await readBody(c.req.raw);
    const nickname = typeof body.nickname === "string" ? body.nickname.trim() : "";
    if (nickname.length < 1 || nickname.length > NICKNAME_MAX) {
      return c.json({ ok: false, error: `nickname must be 1-${NICKNAME_MAX} characters` }, 400, NO_STORE);
    }
    if (!isObject(body.response)) return c.json({ ok: false, error: "response is required" }, 400, NO_STORE);
    const response = body.response as unknown as RegistrationResponseJSON;

    try {
      const tenantId = await findTenantId(c.env.DB, slug);
      if (!tenantId || !(await grantIsLive(c.env.DB, claims.jti, tenantId, claims.sub))) return unauthorized();

      const stored = await takeChallenge(c.env.DB, body.challengeId, tenantId, "register");
      if (!stored || stored.userId !== claims.sub) {
        return c.json({ ok: false, error: "Unknown, expired or already used challenge" }, 400, NO_STORE);
      }
      const result = await verifyRegistrationResponse({
        response,
        expectedChallenge: stored.challenge,
        expectedOrigin: expectedOrigin(c.env.RP_ORIGIN, c.req.url),
        expectedRPID: c.env.RP_ID,
        requireUserVerification: true,
      }).catch(() => null);
      if (!result?.verified) {
        return c.json({ ok: false, error: "Registration not verified" }, 400, NO_STORE);
      }

      const { credential } = result.registrationInfo;
      const now = Date.now();
      const userName = (
        await c.env.DB
          .prepare("SELECT username FROM users WHERE tenant_id = ? AND id = ?")
          .bind(tenantId, claims.sub)
          .first<{ username: string }>()
      )?.username;
      if (!userName) return unauthorized();

      // created_at limits this to the row inserted below. An existing credential ID, sent after the
      // grant was cancelled or expired, must not open the deletes.
      const newExists =
        "EXISTS (SELECT 1 FROM credentials WHERE tenant_id = ? AND user_id = ? AND id = ? AND created_at = ?)";
      const newKey = [tenantId, claims.sub, credential.id, now] as const;
      const assisted =
        `${newExists} AND EXISTS (SELECT 1 FROM recovery_grants ` +
        "WHERE jti = ? AND tenant_id = ? AND user_id = ? AND assisted_recovery_id IS NOT NULL)";
      const assistedKey = [...newKey, claims.jti, tenantId, claims.sub] as const;
      const { ip, userAgent } = requestDetails(c);
      let batch: D1Result[];
      try {
        batch = await c.env.DB.batch([
          c.env.DB
            .prepare(
              "INSERT INTO credentials (id, tenant_id, user_id, public_key, counter, transports, created_at, nickname) " +
                "SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (" +
                "SELECT 1 FROM recovery_grants g WHERE g.jti = ? AND g.tenant_id = ? AND g.user_id = ? " +
                "AND g.expires_at > ? AND (g.assisted_recovery_id IS NULL OR EXISTS (" +
                "SELECT 1 FROM assisted_recoveries r WHERE r.id = g.assisted_recovery_id " +
                "AND r.tenant_id = g.tenant_id AND r.user_id = g.user_id AND r.cancelled_at IS NULL))) " +
                "AND EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = ? AND u.id = ? AND u.status = 'active')",
            )
            .bind(
              credential.id, tenantId, claims.sub, credential.publicKey, credential.counter,
              credential.transports ? JSON.stringify(credential.transports) : null, now, nickname,
              claims.jti, tenantId, claims.sub, now, tenantId, claims.sub,
            ),
          c.env.DB
            .prepare(`DELETE FROM credentials WHERE tenant_id = ? AND user_id = ? AND id != ? AND ${newExists}`)
            .bind(tenantId, claims.sub, credential.id, ...newKey),
          c.env.DB
            .prepare(`DELETE FROM sessions WHERE tenant_id = ? AND user_id = ? AND ${newExists}`)
            .bind(tenantId, claims.sub, ...newKey),
          c.env.DB
            .prepare(
              "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, " +
                "created_at, passkey_name, ip_address, user_agent) " +
                `SELECT ?, ?, ?, ?, ?, 'passkey_recovered', ?, ?, ?, ? WHERE ${newExists}`,
            )
            .bind(
              crypto.randomUUID(), tenantId, claims.sub, userName, claims.sub, now, nickname, ip, userAgent, ...newKey,
            ),
          // Assisted recovery only. These read the grant, so they run before it is deleted.
          c.env.DB
            .prepare(
              "UPDATE users SET totp_secret_enc = NULL, totp_enrolled_at = NULL, totp_last_step = NULL " +
                `WHERE tenant_id = ? AND id = ? AND ${assisted}`,
            )
            .bind(tenantId, claims.sub, ...assistedKey),
          c.env.DB
            .prepare(`DELETE FROM pending_totp WHERE tenant_id = ? AND user_id = ? AND ${assisted}`)
            .bind(tenantId, claims.sub, ...assistedKey),
          c.env.DB
            .prepare(
              "UPDATE assisted_recoveries SET completed_at = ? WHERE tenant_id = ? AND user_id = ? AND id = " +
                "(SELECT assisted_recovery_id FROM recovery_grants WHERE jti = ? AND tenant_id = ? AND user_id = ?) " +
                `AND ${newExists}`,
            )
            .bind(now, tenantId, claims.sub, claims.jti, tenantId, claims.sub, ...newKey),
          // After any recovery, an assisted link that is still open must not replace the new passkey.
          c.env.DB
            .prepare(
              "UPDATE assisted_recoveries SET cancelled_at = ? WHERE tenant_id = ? AND user_id = ? " +
                "AND completed_at IS NULL AND cancelled_at IS NULL " +
                `AND ((opened_at IS NULL AND expires_at > ?) OR opened_at > ?) AND ${newExists}`,
            )
            .bind(now, tenantId, claims.sub, now, now - RECOVERY_TOKEN_TTL_SECONDS * 1000, ...newKey),
          c.env.DB
            .prepare(`DELETE FROM recovery_grants WHERE tenant_id = ? AND user_id = ? AND jti != ? AND ${assisted}`)
            .bind(tenantId, claims.sub, claims.jti, ...assistedKey),
          // Any recovery replaces the passkey, so an open request for this user is retired too.
          c.env.DB
            .prepare(`DELETE FROM recovery_requests WHERE tenant_id = ? AND user_id = ? AND ${newExists}`)
            .bind(tenantId, claims.sub, ...newKey),
          c.env.DB.prepare("DELETE FROM recovery_grants WHERE jti = ?").bind(claims.jti),
        ]);
      } catch (error) {
        if (/UNIQUE|constraint/i.test(errorMessage(error))) {
          return c.json({ ok: false, error: "Passkey already registered" }, 409, NO_STORE);
        }
        throw error;
      }
      // No row inserted means the grant was spent or expired between the check and the batch.
      if (batch[0].meta.changes !== 1) return unauthorized();
      // The TOTP update matches a row only for an assisted grant.
      const totpRemoved = batch[4].meta.changes === 1;

      const email = (
        await c.env.DB
          .prepare("SELECT email FROM users WHERE tenant_id = ? AND id = ?")
          .bind(tenantId, claims.sub)
          .first<{ email: string | null }>()
      )?.email;
      if (email) {
        try {
          await sendMail(
            c.env,
            email,
            "Your passkeys were replaced",
            "A recovery just replaced all passkeys on your account with a new one and signed out your sessions. " +
              (totpRemoved ? "It also removed your authenticator app. Set it up again after you sign in. " : "") +
              "If this was not you, contact your administrator right away.",
          );
        } catch (error) {
          console.error(JSON.stringify({ msg: "recovery passkey notice failed", error: errorMessage(error) }));
        }
      }
      return c.json({ ok: true }, 200, NO_STORE);
    } catch (error) {
      console.error(JSON.stringify({ msg: "recovery passkey verify failed", error: errorMessage(error) }));
      return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
    }
  },
);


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
        .prepare("UPDATE users SET email = ?, email_verified_at = ? WHERE tenant_id = ? AND id = ? AND status = 'active'")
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
