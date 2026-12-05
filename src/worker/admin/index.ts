import { Hono } from "hono";
import { requireAdmin, requireSession } from "../lib/session";

// Admin routes. Mounted at /t/:slug/api/v1/admin by src/worker/index.ts. requireSession checks the
// cookie session and sets c.var.session; requireAdmin then rejects any role other than admin.
// Every route added to this router inherits both guards.
export const admin = new Hono<{ Bindings: Env }>();
admin.use("*", requireSession, requireAdmin);

// Placeholder that proves the admin guard. Real admin routes (users, services, audit log) will be
// added under this router so they inherit the guard.
admin.get("/ping", (c) =>
  c.json({ ok: true, role: c.get("session").role }, 200, { "Cache-Control": "no-store", Pragma: "no-cache" }),
);
