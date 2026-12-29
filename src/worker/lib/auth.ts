import type { MiddlewareHandler } from "hono";
import { expectedOrigin } from "./origin";
import { verifyAccessToken, type AccessClaims } from "./jwt";

declare module "hono" {
  interface ContextVariableMap {
    claims: AccessClaims;
  }
}

// Requires a valid Bearer access token for this tenant (issuer from RP_ORIGIN and :slug)
// with the given audience. If `scope` is set, the token must carry exactly that scope.
// Path generic is `any` so the middleware fits any route literal; the slug is read at runtime.
// oxlint-disable-next-line typescript/no-explicit-any
export const requireToken = (audience: string, scope?: string): MiddlewareHandler<{ Bindings: Env }, any> =>
  async (c, next) => {
    const header = c.req.header("Authorization") ?? "";
    const match = /^Bearer (.+)$/.exec(header);
    if (!match) return c.json({ ok: false, error: "Unauthorized" }, 401);

    const slug = c.req.param("slug") ?? "";
    const issuer = `${expectedOrigin(c.env.RP_ORIGIN, c.req.url)}/t/${slug}`;
    const result = await verifyAccessToken(c.env, match[1], { issuer, audience });
    if (!result.ok) return c.json({ ok: false, error: "Unauthorized" }, 401);
    if (scope !== undefined && result.claims.scope !== scope) {
      return c.json({ ok: false, error: "Unauthorized" }, 401);
    }

    c.set("claims", result.claims);
    await next();
  };
