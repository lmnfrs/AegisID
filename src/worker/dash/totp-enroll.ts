import { Hono } from "hono";
import { encryptSecret } from "../lib/crypto";
import { authRateLimit } from "../lib/ratelimit";
import { requireStepUp } from "../lib/stepup";
import { base32Encode, generateTotpSecret, otpauthUri } from "../lib/totp";
import { errorMessage, findTenantId, validSlug } from "../lib/webauthn-db";
import { secretAad } from "../recover/shared";

export const totpEnroll = new Hono<{ Bindings: Env }>();

// Authed, needs step-up: starts TOTP enrollment. Generates a fresh secret, stored encrypted and not yet active.
totpEnroll.post("/totp/enroll", authRateLimit, requireStepUp, async (c) => {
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
    console.error(JSON.stringify({ msg: "dash totp enroll failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500);
  }
});
