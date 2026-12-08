// OIDC endpoints mounted under /t/:slug/api/v1/oidc by src/worker/index.ts.
import { Hono } from "hono";
import { getPublicSigningJwk } from "../lib/jwt";
import { findTenantId, validSlug } from "../lib/webauthn-db";
import { authorize } from "./authorize";
import { token } from "./token";
import { userinfo } from "./userinfo";

export const oidc = new Hono<{ Bindings: Env }>();
oidc.get("/jwks", async (c) => {
  const slug = c.req.param("slug") ?? "";
  const noStore = { "Cache-Control": "no-store" };
  if (!validSlug(slug)) return c.json({ error: "Invalid tenant slug" }, 400, noStore);
  try {
    if (!(await findTenantId(c.env.DB, slug))) {
      return c.json({ error: "Unknown tenant" }, 404, noStore);
    }
    return c.json({ keys: [getPublicSigningJwk(c.env)] }, 200, {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    });
  } catch {
    console.error(JSON.stringify({ msg: "OIDC JWKS lookup failed" }));
    return c.json({ error: "server_error" }, 500, noStore);
  }
});
oidc.route("/", authorize);
oidc.route("/", token);
oidc.route("/", userinfo);
