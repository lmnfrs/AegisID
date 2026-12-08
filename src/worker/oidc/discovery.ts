import { Hono } from "hono";
import { findTenantId, validSlug } from "../lib/webauthn-db";
import { issuerFor, SUPPORTED_SCOPES } from "./shared";

export const discovery = new Hono<{ Bindings: Env }>();
const NO_STORE = { "Cache-Control": "no-store" };

discovery.get("/openid-configuration", async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ error: "Invalid tenant slug" }, 400, NO_STORE);

  try {
    const issuer = issuerFor(c, slug);
    if (issuer !== `${new URL(c.req.url).origin}/t/${slug}`) {
      return c.json({ error: "Unknown issuer" }, 404, NO_STORE);
    }
    if (!(await findTenantId(c.env.DB, slug))) {
      return c.json({ error: "Unknown tenant" }, 404, NO_STORE);
    }
    const oidcUrl = `${issuer}/api/v1/oidc`;
    return c.json({
      issuer,
      authorization_endpoint: `${oidcUrl}/authorize`,
      token_endpoint: `${oidcUrl}/token`,
      userinfo_endpoint: `${oidcUrl}/userinfo`,
      jwks_uri: `${oidcUrl}/jwks`,
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code"],
      subject_types_supported: ["public"],
      id_token_signing_alg_values_supported: ["ES256"],
      token_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: SUPPORTED_SCOPES,
      authorization_response_iss_parameter_supported: true,
    }, 200, {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    });
  } catch {
    console.error(JSON.stringify({ msg: "OIDC discovery failed" }));
    return c.json({ error: "server_error" }, 500, NO_STORE);
  }
});
