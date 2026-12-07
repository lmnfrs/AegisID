import { Hono } from "hono";
import { errorMessage } from "../lib/webauthn-db";

export const me = new Hono<{ Bindings: Env }>();

// The signed-in user's own profile. Session cookie only; never returns secrets.
me.get("/me", async (c) => {
  const { tenantId, userId } = c.get("session");
  try {
    const user = await c.env.DB
      .prepare(
        "SELECT t.name AS tenant_name, t.slug AS tenant_slug, " +
          "u.username, u.email, u.email_verified_at, u.totp_enrolled_at, u.role " +
          "FROM users u JOIN tenants t ON u.tenant_id = t.id " +
          "WHERE u.tenant_id = ? AND u.id = ?",
      )
      .bind(tenantId, userId)
      .first<{
        tenant_name: string;
        tenant_slug: string;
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
        userId,
        tenantId,
        tenantName: user.tenant_name,
        tenantSlug: user.tenant_slug,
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
