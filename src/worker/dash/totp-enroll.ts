import { Hono } from "hono";
import { encryptSecret, randomToken } from "../lib/crypto";
import { authRateLimit } from "../lib/ratelimit";
import { requireStepUp, STEPUP_REQUIRED, STEPUP_TTL_MS } from "../lib/stepup";
import { base32Encode, generateTotpSecret, otpauthUri } from "../lib/totp";
import { errorMessage } from "../lib/webauthn-db";
import { secretAad } from "../recover/shared";

export const totpEnroll = new Hono<{ Bindings: Env }>();

// Starting setup replaces only the pending attempt, never the active factor.
totpEnroll.post("/totp/enroll", authRateLimit, requireStepUp, async (c) => {
  const { tenantId, userId, username, idHash } = c.get("session");

  try {
    const secret = generateTotpSecret();
    const encrypted = await encryptSecret(c.env, secret, secretAad(tenantId, userId));
    const attemptId = randomToken();
    const now = Date.now();
    const result = await c.env.DB.prepare(
      "INSERT INTO pending_totp (tenant_id, user_id, attempt_id, secret_enc, session_id_hash, expires_at) " +
      "SELECT s.tenant_id, s.user_id, ?, ?, s.id_hash, MIN(?, s.expires_at, s.stepup_until) " +
      "FROM sessions s WHERE s.id_hash = ? AND s.tenant_id = ? AND s.user_id = ? " +
      "AND s.expires_at > ? AND s.stepup_until > ? " +
      "ON CONFLICT (tenant_id, user_id) DO UPDATE SET attempt_id = excluded.attempt_id, " +
      "secret_enc = excluded.secret_enc, session_id_hash = excluded.session_id_hash, expires_at = excluded.expires_at",
    ).bind(attemptId, encrypted, now + STEPUP_TTL_MS, idHash, tenantId, userId, now, now).run();
    if (result.meta.changes !== 1) {
      return c.json(STEPUP_REQUIRED, 403, { "Cache-Control": "no-store", Pragma: "no-cache" });
    }

    return c.json({
      ok: true,
      attemptId,
      otpauth: otpauthUri({ issuer: c.env.RP_NAME, account: username, secret }),
      secret: base32Encode(secret),
    }, 200, { "Cache-Control": "no-store", Pragma: "no-cache" });
  } catch (error) {
    console.error(JSON.stringify({ msg: "dash totp enroll failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500);
  }
});
