// Authorize, token and userinfo endpoints. Mounted under /t/:slug/api/v1/oidc by src/worker/index.ts.
import { Hono } from "hono";
import { authorize } from "./authorize";
import { token } from "./token";
import { userinfo } from "./userinfo";

export const oidc = new Hono<{ Bindings: Env }>();
oidc.route("/", authorize);
oidc.route("/", token);
oidc.route("/", userinfo);
