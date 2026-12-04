// Authorization code endpoints. Mounted under /t/:slug/api/v1/oidc by src/worker/index.ts.
import { Hono } from "hono";
import { authorize } from "./authorize";
import { token } from "./token";

export const oidc = new Hono<{ Bindings: Env }>();
oidc.route("/", authorize);
oidc.route("/", token);
