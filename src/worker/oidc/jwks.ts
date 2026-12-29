import { Hono } from "hono";
import { getPublicSigningJwk } from "../lib/jwt";
import { findTenantId, validSlug } from "../lib/webauthn-db";

export const jwks = new Hono<{ Bindings: Env }>();
jwks.get("/jwks", async (c) => {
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
