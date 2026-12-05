import type { Context } from "hono";
import { expectedOrigin } from "../lib/origin";

export const MAX_TEXT_LENGTH = 512;

export const SUPPORTED_SCOPES = ["openid", "profile", "email"];

// undefined = absent, null = repeated (invalid), string = the single value.
export function singleParam(params: URLSearchParams, name: string): string | null | undefined {
  const values = params.getAll(name);
  if (values.length > 1) return null;
  return values[0];
}

export function issuerFor(c: Context<{ Bindings: Env }>, slug: string): string {
  return `${expectedOrigin(c.env.RP_ORIGIN, c.req.url)}/t/${slug}`;
}
