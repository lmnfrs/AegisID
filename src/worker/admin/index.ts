import { Hono } from "hono";
import { listActivityEvents } from "../lib/activity-events";
import { requireAdmin, requireSession } from "../lib/session";
import { accounts } from "./accounts";
import { contact } from "./contact";
import { enrollment } from "./enrollment";
import { recoveries } from "./recoveries";
import { users } from "./users";
import { services } from "./services";

// Admin routes. Mounted at /t/:slug/api/v1/admin by src/worker/index.ts. requireSession checks the
// cookie session and sets c.var.session; requireAdmin then rejects any role other than admin.
// Every route added to this router inherits both guards.
export const admin = new Hono<{ Bindings: Env }>();
admin.use("*", requireSession, requireAdmin);

// Allows clients to check whether the current session has admin access.
admin.get("/ping", (c) =>
  c.json({ ok: true, role: c.get("session").role }, 200, { "Cache-Control": "no-store", Pragma: "no-cache" }),
);
admin.get("/audit", (c) => listActivityEvents(c, "admin"));
admin.route("/", users);
admin.route("/", enrollment);
admin.route("/", recoveries);
admin.route("/", accounts);
admin.route("/", services);
admin.route("/", contact);
