// Signed-in tenant user routes, guarded by the cookie session. Mounted at /t/:slug/api/v1/dash by
// src/worker/index.ts. requireSession validates the slug, checks the session cookie and sets
// c.var.session; see ../lib/session.ts.
import { Hono } from "hono";
import { listActivityEvents } from "../lib/activity-events";
import { requireSession } from "../lib/session";
import { contact } from "./contact";
import { email } from "./email";
import { me } from "./me";
import { passkeys } from "./passkeys";
import { stepup } from "./stepup";
import { totpConfirm } from "./totp-confirm";
import { totpEnroll } from "./totp-enroll";

export const dash = new Hono<{ Bindings: Env }>();
dash.use("*", requireSession);
dash.get("/activity", (c) => listActivityEvents(c, "user"));
dash.route("/", me);
dash.route("/", passkeys);
dash.route("/stepup", stepup);
dash.route("/", totpEnroll);
dash.route("/", totpConfirm);
dash.route("/", email);
dash.route("/", contact);
