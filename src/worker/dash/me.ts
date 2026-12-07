import { Hono } from "hono";
import { errorMessage } from "../lib/webauthn-db";

export const me = new Hono<{ Bindings: Env }>();

// The signed-in user's own profile. Session cookie only; never returns secrets.
me.get("/me", async (c) => {
  const { tenantId, userId } = c.get("session");
  try {
    const user = await c.env.DB
      .prepare(
        "SELECT t.name AS tenant_name, t.slug AS tenant_slug, t.description AS tenant_description, t.status AS tenant_status, " +
          "u.username, u.email, u.email_verified_at, u.totp_enrolled_at, u.role, u.full_name, " +
          "EXISTS (SELECT 1 FROM credentials c WHERE c.tenant_id = u.tenant_id AND c.user_id = u.id) AS enrolled " +
          "FROM users u JOIN tenants t ON u.tenant_id = t.id " +
          "WHERE u.tenant_id = ? AND u.id = ?",
      )
      .bind(tenantId, userId)
      .first<{
        tenant_name: string;
        tenant_slug: string;
        tenant_description: string | null;
        tenant_status: "active" | "inactive" | null;
        full_name: string | null;
        enrolled: number;
        username: string;
        email: string | null;
        email_verified_at: number | null;
        totp_enrolled_at: number | null;
        role: string;
      }>();
    if (!user) return c.json({ ok: false, error: "Unauthorized" }, 401, { "Cache-Control": "no-store" });
    // TODO: Persist successful sign-ins in tenant-scoped history that survives logout and session expiry.
    // Read Last Session from that history once it exists.
    const lastSession = await c.env.DB.prepare(
      "SELECT s.created_at, s.country, s.authenticator_attachment, s.credential_id IS NOT NULL AS has_credential, s.last_client_id IS NOT NULL AS has_client, " +
        "c.nickname AS passkey_name, client.name AS service_name " +
        "FROM sessions s LEFT JOIN credentials c ON c.tenant_id = s.tenant_id AND c.user_id = s.user_id AND c.id = s.credential_id " +
        "LEFT JOIN oidc_clients client ON client.tenant_id = s.tenant_id AND client.client_id = s.last_client_id " +
        "WHERE s.tenant_id = ? AND s.user_id = ? ORDER BY s.created_at DESC, s.id_hash DESC LIMIT 1",
    ).bind(tenantId, userId).first<{
      created_at: number;
      country: string | null;
      authenticator_attachment: "platform" | "cross-platform" | null;
      has_credential: number;
      has_client: number;
      passkey_name: string | null;
      service_name: string | null;
    }>();
    return c.json(
      {
        ok: true,
        userId,
        tenantId,
        tenantName: user.tenant_name,
        tenantSlug: user.tenant_slug,
        username: user.username,
        fullName: user.full_name,
        // Enrollment status only; it does not indicate whether an account is disabled.
        accountStatus: user.enrolled ? "active" : "pending_enrollment",
        tenantDescription: user.tenant_description,
        tenantStatus: user.tenant_status,
        lastSession: lastSession ? {
          createdAt: lastSession.created_at,
          serviceName: lastSession.service_name ?? (lastSession.has_credential && !lastSession.has_client ? "AegisID" : null),
          country: lastSession.country,
          passkeyName: lastSession.passkey_name,
          authenticatorAttachment: lastSession.authenticator_attachment,
        } : null,
        email: user.email,
        emailVerified: user.email_verified_at !== null,
        totpEnrolled: user.totp_enrolled_at !== null,
        totpEnrolledAt: user.totp_enrolled_at,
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
