import { Hono } from "hono";
import { errorMessage } from "../lib/webauthn-db";

export const users = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;

users.get("/users", async (c) => {
  const { tenantId } = c.get("session");
  try {
    const { results } = await c.env.DB
      .prepare(
        "SELECT u.id, u.username, u.full_name, u.email, u.role, u.created_at, u.totp_enrolled_at, " +
          "(SELECT COUNT(*) FROM credentials c WHERE c.tenant_id = u.tenant_id AND c.user_id = u.id) AS passkey_count, " +
          "(SELECT MAX(s.created_at) FROM sessions s WHERE s.tenant_id = u.tenant_id AND s.user_id = u.id) AS last_login_at " +
          "FROM users u WHERE u.tenant_id = ? ORDER BY u.created_at DESC, u.id",
      )
      .bind(tenantId)
      .all<{
        id: string;
        username: string;
        full_name: string | null;
        email: string | null;
        role: string;
        created_at: number;
        totp_enrolled_at: number | null;
        passkey_count: number;
        last_login_at: number | null;
      }>();

    return c.json(
      {
        ok: true,
        users: results.map((user) => ({
          id: user.id,
          username: user.username,
          fullName: user.full_name,
          email: user.email,
          role: user.role === "admin" ? "admin" : "user",
          createdAt: user.created_at,
          totpEnabled: user.totp_enrolled_at !== null,
          passkeyCount: user.passkey_count,
          lastLoginAt: user.last_login_at,
        })),
      },
      200,
      NO_STORE,
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "admin users list failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});
