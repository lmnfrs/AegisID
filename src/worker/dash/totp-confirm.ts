import { Hono } from "hono";
import { authRateLimit } from "../lib/ratelimit";
import { requireStepUp } from "../lib/stepup";
import { errorMessage, readBody, toBytes } from "../lib/webauthn-db";
import { decryptUserSecret } from "../recover/shared";
import { verifyTotp } from "../lib/totp";

export const totpConfirm = new Hono<{ Bindings: Env }>();

// Confirmation promotes exactly the attempt verified by this session.
totpConfirm.post("/totp/confirm", authRateLimit, requireStepUp, async (c) => {
  const { tenantId, userId, idHash } = c.get("session");
  const body = await readBody(c.req.raw);
  if (typeof body.attemptId !== "string") return c.json({ ok: false, error: "Invalid or expired attempt" }, 409);

  try {
    const pending = await c.env.DB.prepare(
      "SELECT secret_enc FROM pending_totp WHERE tenant_id = ? AND user_id = ? " +
      "AND attempt_id = ? AND session_id_hash = ? AND expires_at > ?",
    ).bind(tenantId, userId, body.attemptId, idHash, Date.now())
      .first<{ secret_enc: unknown }>();
    if (!pending) return c.json({ ok: false, error: "Invalid or expired attempt" }, 409);

    const ciphertext = toBytes(pending.secret_enc);
    const secret = await decryptUserSecret(c.env, tenantId, userId, ciphertext);
    const step = await verifyTotp(secret, body.code, Date.now(), null);
    if (step === null) return c.json({ ok: false, error: "Invalid code" }, 400);

    const now = Date.now();
    const [updated] = await c.env.DB.batch([
      c.env.DB.prepare(
        "UPDATE users SET totp_secret_enc = ?, totp_enrolled_at = ?, totp_last_step = ? " +
        "WHERE tenant_id = ? AND id = ? AND EXISTS (SELECT 1 FROM pending_totp p " +
        "JOIN sessions s ON s.id_hash = p.session_id_hash AND s.tenant_id = p.tenant_id AND s.user_id = p.user_id " +
        "WHERE p.tenant_id = users.tenant_id AND p.user_id = users.id AND p.attempt_id = ? " +
        "AND p.session_id_hash = ? AND p.secret_enc = ? AND p.expires_at > ? " +
        "AND s.expires_at > ? AND s.stepup_until > ?)",
      ).bind(ciphertext, now, step, tenantId, userId, body.attemptId, idHash, ciphertext, now, now, now),
      c.env.DB.prepare(
        "DELETE FROM pending_totp WHERE tenant_id = ? AND user_id = ? AND attempt_id = ? " +
        "AND session_id_hash = ? AND secret_enc = ? AND EXISTS (SELECT 1 FROM users u " +
        "WHERE u.tenant_id = pending_totp.tenant_id AND u.id = pending_totp.user_id " +
        "AND u.totp_secret_enc = pending_totp.secret_enc AND u.totp_enrolled_at = ? AND u.totp_last_step = ?)",
      ).bind(tenantId, userId, body.attemptId, idHash, ciphertext, now, step),
    ]);
    if (updated.meta.changes !== 1) return c.json({ ok: false, error: "Invalid or expired attempt" }, 409);
    return c.json({ ok: true, enrolledAt: now });
  } catch (error) {
    console.error(JSON.stringify({ msg: "dash totp confirm failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500);
  }
});
