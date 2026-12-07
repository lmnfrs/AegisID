import { Hono } from "hono";
import { authRateLimit } from "../lib/ratelimit";
import { requireStepUp } from "../lib/stepup";
import { errorMessage, findTenantId, readBody, validSlug } from "../lib/webauthn-db";
import { decryptUserSecret } from "../recover/shared";
import { verifyTotp } from "../lib/totp";

export const totpConfirm = new Hono<{ Bindings: Env }>();

// Authed, needs step-up: confirms enrollment with a code from the authenticator app.
totpConfirm.post("/totp/confirm", authRateLimit, requireStepUp, async (c) => {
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
    console.error(JSON.stringify({ msg: "dash totp confirm failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500);
  }
});
