import { Hono } from "hono";
import { errorMessage } from "../lib/webauthn-db";

export const passkeys = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;

passkeys.get("/passkeys", async (c) => {
  const { tenantId, userId } = c.get("session");
  try {
    const { results } = await c.env.DB
      .prepare(
        "SELECT id, nickname, created_at, last_used_at FROM credentials " +
          "WHERE tenant_id = ? AND user_id = ? ORDER BY created_at DESC, id",
      )
      .bind(tenantId, userId)
      .all<{
        id: string;
        nickname: string | null;
        created_at: number;
        last_used_at: number | null;
      }>();

    return c.json(
      {
        ok: true,
        passkeys: results.map((credential) => ({
          id: credential.id,
          nickname: credential.nickname,
          createdAt: credential.created_at,
          lastUsedAt: credential.last_used_at,
        })),
      },
      200,
      NO_STORE,
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "dash passkeys failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});
