import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { generateRegistrationOptions, verifyRegistrationResponse } from "@simplewebauthn/server";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { encryptSecret, randomToken, sha256 } from "../lib/crypto";
import { expectedOrigin } from "../lib/origin";
import { passkeyLabel } from "../lib/passkey-label";
import { authRateLimit } from "../lib/ratelimit";
import { requestDetails } from "../lib/request-details";
import { base32Encode, generateTotpSecret, otpauthUri, verifyTotp } from "../lib/totp";
import { requireTurnstile } from "../lib/turnstile";
import {
  errorMessage,
  findTenantId,
  isObject,
  readBody,
  saveChallenge,
  takeChallenge,
  toBytes,
  validSlug,
} from "../lib/webauthn-db";
import { decryptUserSecret, secretAad, sendMail } from "../recover/shared";

// Enrollment by admin invitation (ADR 0010). Mounted at /t/:slug/api/v1/enroll by src/worker/index.ts.
//
// - POST /start exchanges the emailed link token for a transaction token. The link stays valid, so
//   a page reload can start over; each start invalidates the previous transaction.
// - The other routes need the transaction token as a Bearer token.
// - The passkey and TOTP secret stay in enrollment_invitations until /complete commits everything in
//   one batch. Until then the user has no credential and cannot sign in.
export const enroll = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
const TX_TTL_MS = 15 * 60 * 1000;
const NICKNAME_MAX = 64;
const UNAUTHORIZED = { ok: false, error: "Unauthorized" } as const;
const SERVER_ERROR = { ok: false, error: "Server error" } as const;

// Re-checked at every step: the user must still be active and have no passkey.
const ENROLLABLE =
  "EXISTS (SELECT 1 FROM users u WHERE u.tenant_id = enrollment_invitations.tenant_id " +
  "AND u.id = enrollment_invitations.user_id AND u.status = 'active') " +
  "AND NOT EXISTS (SELECT 1 FROM credentials c WHERE c.tenant_id = enrollment_invitations.tenant_id " +
  "AND c.user_id = enrollment_invitations.user_id)";
const LIVE_TX = `tenant_id = ? AND tx_hash = ? AND tx_expires_at > ? AND ${ENROLLABLE}`;

type EnrollmentInfo = {
  tenantId: string;
  userId: string;
  username: string;
  tenantName: string;
  userHandle: Uint8Array<ArrayBuffer>;
  txHash: Uint8Array<ArrayBuffer>;
};

declare module "hono" {
  interface ContextVariableMap {
    enrollment: EnrollmentInfo;
  }
}

// Requires a live transaction token for this tenant. Every failure looks the same.
// oxlint-disable-next-line typescript/no-explicit-any
const requireEnrollment: MiddlewareHandler<{ Bindings: Env }, any> = async (c, next) => {
  const slug = c.req.param("slug") ?? "";
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(c.req.header("Authorization") ?? "");
  if (!match || !validSlug(slug)) return c.json(UNAUTHORIZED, 401, NO_STORE);
  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json(UNAUTHORIZED, 401, NO_STORE);
    const txHash = await sha256(match[1]);
    const row = await c.env.DB
      .prepare(
        "SELECT users.id, users.username, users.user_handle, tenants.name AS tenant_name " +
          "FROM enrollment_invitations " +
          "JOIN users ON users.tenant_id = enrollment_invitations.tenant_id " +
          "AND users.id = enrollment_invitations.user_id " +
          "JOIN tenants ON tenants.id = enrollment_invitations.tenant_id " +
          `WHERE enrollment_invitations.${LIVE_TX}`,
      )
      .bind(tenantId, txHash, Date.now())
      .first<{ id: string; username: string; user_handle: unknown; tenant_name: string }>();
    if (!row) return c.json(UNAUTHORIZED, 401, NO_STORE);
    c.set("enrollment", {
      tenantId,
      userId: row.id,
      username: row.username,
      tenantName: row.tenant_name,
      userHandle: toBytes(row.user_handle),
      txHash,
    });
  } catch (error) {
    console.error(JSON.stringify({ msg: "enroll authorization failed", error: errorMessage(error) }));
    return c.json(SERVER_ERROR, 500, NO_STORE);
  }
  await next();
};

enroll.post("/start", authRateLimit, requireTurnstile("enroll_start"), async (c) => {
  const slug = c.req.param("slug") ?? "";
  const body = await readBody(c.req.raw);
  if (!validSlug(slug) || typeof body.token !== "string") return c.json(UNAUTHORIZED, 401, NO_STORE);

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json(UNAUTHORIZED, 401, NO_STORE);

    const token = randomToken();
    const now = Date.now();
    const started = await c.env.DB
      .prepare(
        "UPDATE enrollment_invitations SET tx_hash = ?, tx_expires_at = MIN(?, expires_at), " +
          "credential_id = NULL, public_key = NULL, counter = NULL, transports = NULL, nickname = NULL, " +
          `totp_secret_enc = NULL WHERE tenant_id = ? AND token_hash = ? AND expires_at > ? AND ${ENROLLABLE} ` +
          "RETURNING user_id, email, tx_expires_at",
      )
      .bind(await sha256(token), now + TX_TTL_MS, tenantId, await sha256(body.token), now)
      .first<{ user_id: string; email: string; tx_expires_at: number }>();
    if (!started) return c.json(UNAUTHORIZED, 401, NO_STORE);

    const user = await c.env.DB
      .prepare("SELECT username, full_name FROM users WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, started.user_id)
      .first<{ username: string; full_name: string | null }>();
    if (!user) return c.json(UNAUTHORIZED, 401, NO_STORE);

    return c.json(
      {
        ok: true,
        token,
        expiresAt: started.tx_expires_at,
        user: { username: user.username, fullName: user.full_name, email: started.email },
      },
      200,
      NO_STORE,
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "enroll start failed", error: errorMessage(error) }));
    return c.json(SERVER_ERROR, 500, NO_STORE);
  }
});

enroll.post("/passkey/options", authRateLimit, requireEnrollment, async (c) => {
  const { tenantId, userId, username, tenantName, userHandle } = c.get("enrollment");
  try {
    const options = await generateRegistrationOptions({
      rpName: c.env.RP_NAME,
      rpID: c.env.RP_ID,
      userName: passkeyLabel(username, tenantName),
      userDisplayName: passkeyLabel(username, tenantName),
      userID: userHandle,
      attestationType: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    const challengeId = await saveChallenge(c.env.DB, tenantId, options.challenge, "register", userId);
    return c.json({ ok: true, challengeId, options }, 200, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "enroll passkey options failed", error: errorMessage(error) }));
    return c.json(SERVER_ERROR, 500, NO_STORE);
  }
});

// Stores the verified passkey as pending and issues a TOTP secret. Repeating this step replaces both.
enroll.post("/passkey/verify", authRateLimit, requireEnrollment, async (c) => {
  const { tenantId, userId, username, txHash } = c.get("enrollment");
  const body = await readBody(c.req.raw);
  const nickname = typeof body.nickname === "string" ? body.nickname.trim() : "";
  if (nickname.length < 1 || nickname.length > NICKNAME_MAX) {
    return c.json({ ok: false, error: `nickname must be 1-${NICKNAME_MAX} characters` }, 400, NO_STORE);
  }
  if (!isObject(body.response)) return c.json({ ok: false, error: "response is required" }, 400, NO_STORE);
  const response = body.response as unknown as RegistrationResponseJSON;

  try {
    const stored = await takeChallenge(c.env.DB, body.challengeId, tenantId, "register");
    if (!stored || stored.userId !== userId) {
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
    const duplicate = await c.env.DB
      .prepare("SELECT 1 AS found FROM credentials WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, credential.id)
      .first();
    if (duplicate) return c.json({ ok: false, error: "Passkey already registered" }, 409, NO_STORE);

    const secret = generateTotpSecret();
    const encrypted = await encryptSecret(c.env, secret, secretAad(tenantId, userId));
    const saved = await c.env.DB
      .prepare(
        "UPDATE enrollment_invitations SET credential_id = ?, public_key = ?, counter = ?, transports = ?, " +
          `nickname = ?, totp_secret_enc = ? WHERE ${LIVE_TX}`,
      )
      .bind(
        credential.id, credential.publicKey, credential.counter,
        credential.transports ? JSON.stringify(credential.transports) : null, nickname, encrypted,
        tenantId, txHash, Date.now(),
      )
      .run();
    if (saved.meta.changes !== 1) return c.json(UNAUTHORIZED, 401, NO_STORE);

    return c.json(
      {
        ok: true,
        otpauth: otpauthUri({ issuer: c.env.RP_NAME, account: username, secret }),
        secret: base32Encode(secret),
      },
      200,
      NO_STORE,
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "enroll passkey verify failed", error: errorMessage(error) }));
    return c.json(SERVER_ERROR, 500, NO_STORE);
  }
});

enroll.post("/complete", authRateLimit, requireEnrollment, async (c) => {
  const { tenantId, userId, username, txHash } = c.get("enrollment");
  const body = await readBody(c.req.raw);

  let email: string;
  try {
    const pending = await c.env.DB
      .prepare(
        "SELECT email, credential_id, totp_secret_enc FROM enrollment_invitations " +
          "WHERE tenant_id = ? AND tx_hash = ? AND credential_id IS NOT NULL AND totp_secret_enc IS NOT NULL",
      )
      .bind(tenantId, txHash)
      .first<{ email: string; credential_id: string; totp_secret_enc: unknown }>();
    if (!pending) return c.json({ ok: false, error: "Register a passkey first" }, 409, NO_STORE);
    email = pending.email;

    const ciphertext = toBytes(pending.totp_secret_enc);
    const secret = await decryptUserSecret(c.env, tenantId, userId, ciphertext);
    const now = Date.now();
    const { ip, userAgent } = requestDetails(c);
    const step = await verifyTotp(secret, body.code, now, null);
    if (step === null) return c.json({ ok: false, error: "Invalid code" }, 400, NO_STORE);

    // The insert only happens while the transaction is live and still holds the passkey and secret
    // checked above. Each later statement runs only if the one before it changed a row, so a
    // replayed or raced request changes nothing.
    let batch: D1Result[];
    try {
      batch = await c.env.DB.batch([
        c.env.DB
          .prepare(
            "INSERT INTO credentials (id, tenant_id, user_id, public_key, counter, transports, created_at, nickname) " +
              "SELECT credential_id, tenant_id, user_id, public_key, counter, transports, ?, nickname " +
              `FROM enrollment_invitations WHERE ${LIVE_TX} AND credential_id = ? AND totp_secret_enc = ?`,
          )
          .bind(now, tenantId, txHash, now, pending.credential_id, ciphertext),
        c.env.DB
          .prepare(
            "UPDATE users SET totp_secret_enc = ?, totp_enrolled_at = ?, totp_last_step = ?, " +
              "email_verified_at = CASE WHEN email = ? THEN ? ELSE email_verified_at END " +
              "WHERE tenant_id = ? AND id = ? AND changes() = 1",
          )
          .bind(ciphertext, now, step, email, now, tenantId, userId),
        c.env.DB
          .prepare(
            "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, subject_user_id, kind, " +
              "created_at, passkey_name, ip_address, user_agent) " +
              "SELECT ?, tenant_id, user_id, ?, user_id, 'user_enrolled', ?, nickname, ?, ? " +
              "FROM enrollment_invitations WHERE tenant_id = ? AND tx_hash = ? AND changes() = 1",
          )
          .bind(crypto.randomUUID(), username, now, ip, userAgent, tenantId, txHash),
        c.env.DB
          .prepare("DELETE FROM enrollment_invitations WHERE tenant_id = ? AND tx_hash = ? AND changes() = 1")
          .bind(tenantId, txHash),
      ]);
    } catch (error) {
      if (/UNIQUE|constraint/i.test(errorMessage(error))) {
        return c.json({ ok: false, error: "Passkey already registered" }, 409, NO_STORE);
      }
      throw error;
    }
    if (batch[0].meta.changes !== 1) return c.json(UNAUTHORIZED, 401, NO_STORE);
  } catch (error) {
    console.error(JSON.stringify({ msg: "enroll complete failed", error: errorMessage(error) }));
    return c.json(SERVER_ERROR, 500, NO_STORE);
  }

  try {
    await sendMail(
      c.env,
      email,
      "Your account is ready",
      "A passkey and an authenticator app were just set up for your account. If this was not you, contact your administrator right away.",
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "enrollment notice failed", error: errorMessage(error) }));
  }
  return c.json({ ok: true }, 200, NO_STORE);
});
