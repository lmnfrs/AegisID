import { Hono } from "hono";
import { encryptSecret } from "../lib/crypto";
import { expectedOrigin } from "../lib/origin";
import { authRateLimit } from "../lib/ratelimit";
import { requireSession } from "../lib/session";
import {
  base32Encode,
  generateTotpSecret,
  otpauthUri,
  verifyTotp,
} from "../lib/totp";
import {
  errorMessage,
  findTenantId,
  readBody,
  validSlug,
} from "../lib/webauthn-db";
import {
  createToken,
  decryptUserSecret,
  parseEmail,
  secretAad,
  sendMail,
} from "../recover/shared";

// Signed-in tenant user routes, guarded by the cookie session. Mounted at /t/:slug/api/v1/dash by
// src/worker/index.ts. requireSession validates the slug, checks the session cookie and sets
// c.var.session; see ../lib/session.ts.
export const dash = new Hono<{ Bindings: Env }>();
dash.use("*", requireSession);

// The signed-in user's own profile. Session cookie only; never returns secrets.
dash.get("/me", async (c) => {
  const { tenantId, userId } = c.get("session");
  try {
    const user = await c.env.DB
      .prepare(
        "SELECT username, email, email_verified_at, totp_enrolled_at, role FROM users " +
          "WHERE tenant_id = ? AND id = ?",
      )
      .bind(tenantId, userId)
      .first<{
        username: string;
        email: string | null;
        email_verified_at: number | null;
        totp_enrolled_at: number | null;
        role: string;
      }>();
    if (!user) return c.json({ ok: false, error: "Unauthorized" }, 401, { "Cache-Control": "no-store" });
    return c.json(
      {
        ok: true,
        username: user.username,
        email: user.email,
        emailVerified: user.email_verified_at !== null,
        totpEnrolled: user.totp_enrolled_at !== null,
        role: user.role === "admin" ? "admin" : "user",
      },
      200,
      { "Cache-Control": "no-store", Pragma: "no-cache" },
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "login me failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, { "Cache-Control": "no-store" });
  }
});

// Authed: starts TOTP enrollment. Generates a fresh secret, stored encrypted and not yet active.
dash.post("/totp/enroll", authRateLimit, async (c) => {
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

// Authed: confirms enrollment with a code from the authenticator app.
dash.post("/totp/confirm", authRateLimit, async (c) => {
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

// Authed: sends a verification link to a new address. users.email is not changed until
// the link is used.
dash.post("/email", authRateLimit, async (c) => {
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
    console.error(JSON.stringify({ msg: "dash email failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500);
  }
});
