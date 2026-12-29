import { Hono } from "hono";
import { devEmail } from "./dev/email";
import { auth } from "./dev/webauthn";
import { devTenants } from "./dev/tenants";
import { devToken } from "./dev/token";
import { recover } from "./recover";
import { login } from "./login";
import { neutralLogin } from "./login/neutral";
import { enroll } from "./enroll";
import { dash } from "./dash";
import { admin } from "./admin";
import { oidc } from "./oidc";
import { discovery } from "./oidc/discovery";
import { clearOldRequestDetails } from "./scheduled";

const app = new Hono<{ Bindings: Env }>();

app.get("/healthz", (c) => c.text("ok"));

const t = new Hono<{ Bindings: Env }>()
  .basePath("/t/:slug");

t.get("/api/v1/health", (c) =>
  c.json({
    ok: true,
    tenant: c.req.param("slug"),
  })
);

// Production routes: recovery and TOTP enrollment. Not dev-gated.
t.route("/api/v1", recover);
t.route("/api/v1/login", login);
t.route("/api/v1/enroll", enroll);
t.route("/api/v1/dash", dash);
t.route("/api/v1/admin", admin);
t.route("/api/v1/oidc", oidc);
t.route("/.well-known", discovery);

// Dev-only: same gate as the /dev/email page in src/web/App.tsx.
const showDev =
  import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV === "true";

if (showDev) t.route("/api/v1/email", devEmail);
if (showDev) t.route("/api/v1/dev/auth", auth);

if (showDev) app.route("/api/v1/dev/tenants", devTenants);
if (showDev) app.route("/api/v1/dev/token", devToken);

// Tenant-neutral sign-in: the one production route outside /t/:slug (ADR 0014). Not dev-gated.
app.route("/api/v1/login", neutralLogin);

app.route("/", t);

export default {
  fetch: app.fetch,
  // Daily cron from cloudflare.config.ts (production only).
  async scheduled(controller, env) {
    await clearOldRequestDetails(env.DB, controller.scheduledTime);
  },
} satisfies ExportedHandler<Env>;
