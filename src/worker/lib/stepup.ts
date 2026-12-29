import type { MiddlewareHandler } from "hono";

// Step-up: a short window on the session that opens after the user re-proves possession of an
// existing passkey (see ../dash/stepup.ts). Sensitive routes add requireStepUp, which refuses
// with STEPUP_REQUIRED when it is closed. The window is stored on the session row, so logout or session
// expiry closes it, and the client can neither set nor extend it.
export const STEPUP_TTL_MS = 5 * 60 * 1000;

export const STEPUP_REQUIRED = { ok: false, error: "Confirm with an existing passkey first" } as const;

export async function stepUpOpen(
  db: D1Database,
  tenantId: string,
  idHash: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS open FROM sessions WHERE id_hash = ? AND tenant_id = ? AND stepup_until > ?")
    .bind(idHash, tenantId, Date.now())
    .first();
  return !!row;
}

// Guard for sensitive routes. Must run after requireSession (it reads c.var.session). Returns 403
// STEPUP_REQUIRED while the window is closed; the SPA then sends the user to /t/:slug/stepup.
// Path generic is `any` so the middleware fits any route literal.
// oxlint-disable-next-line typescript/no-explicit-any
export const requireStepUp: MiddlewareHandler<{ Bindings: Env }, any> = async (c, next) => {
  const { tenantId, idHash } = c.get("session");
  if (!(await stepUpOpen(c.env.DB, tenantId, idHash))) {
    return c.json(STEPUP_REQUIRED, 403, { "Cache-Control": "no-store", Pragma: "no-cache" });
  }
  await next();
};
