import { Hono } from "hono";
import { expectedOrigin } from "../lib/origin";
import { authRateLimit } from "../lib/ratelimit";
import { requireStepUp } from "../lib/stepup";
import { errorMessage, findTenantId, readBody, validSlug } from "../lib/webauthn-db";
import { createToken, parseEmail, sendMail } from "../recover/shared";

export const email = new Hono<{ Bindings: Env }>();

// Authed, needs step-up: sends a verification link to a new address. users.email is not changed until
// the link is used.
email.post("/email", authRateLimit, requireStepUp, async (c) => {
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
