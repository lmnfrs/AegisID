import type { Context, MiddlewareHandler } from "hono";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { expectedOrigin } from "../lib/origin";
import { createSession } from "../lib/session";
import type { StoredCredential } from "../lib/webauthn-db";

// The part of passkey sign-in that the tenant route and the tenant-neutral route share. Each route
// finds the challenge and the account its own way, then turns the outcome into its own answer.

export const ACCOUNT_DISABLED = {
  ok: false,
  code: "ACCOUNT_DISABLED",
  error: "This account has been disabled. Contact your administrator.",
} as const;

// Login CSRF guard. A cross-site form cannot send application/json without a CORS preflight, so
// another site cannot post its own assertion and sign a visitor in to an account it controls.
// Path generic is `any` so the middleware fits any route literal.
// oxlint-disable-next-line typescript/no-explicit-any
export const requireJson: MiddlewareHandler<{ Bindings: Env }, any> = async (c, next) => {
  if (!(c.req.header("Content-Type") ?? "").toLowerCase().startsWith("application/json")) {
    return c.json({ ok: false, error: "Content-Type must be application/json" }, 415, { "Cache-Control": "no-store" });
  }
  await next();
};

export type SignInResult =
  | { outcome: "ok" }
  | { outcome: "handle_mismatch" }
  // The WebAuthn library threw: malformed or wrong assertion data.
  | { outcome: "invalid"; error: unknown }
  | { outcome: "unverified" }
  | { outcome: "disabled" };

// `tenantId`, `slug` and `known` must come from the database, never from request input alone.
// Database errors are thrown.
export async function completeSignIn(
  c: Context<{ Bindings: Env }>,
  input: {
    tenantId: string;
    slug: string;
    known: StoredCredential;
    response: AuthenticationResponseJSON;
    challenge: string;
  },
): Promise<SignInResult> {
  const { tenantId, slug, known, response, challenge } = input;
  const presentedHandle = response.response?.userHandle;
  if (presentedHandle !== undefined && presentedHandle !== null) {
    if (presentedHandle !== isoBase64URL.fromBuffer(known.userHandle)) {
      return { outcome: "handle_mismatch" };
    }
  }

  let result: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: expectedOrigin(c.env.RP_ORIGIN, c.req.url),
      expectedRPID: c.env.RP_ID,
      credential: known.credential,
      requireUserVerification: true,
    });
  } catch (error) {
    return { outcome: "invalid", error };
  }
  if (!result.verified) return { outcome: "unverified" };
  // Answered only after a valid assertion, so the response does not reveal suspension to anyone else.
  if (!known.active) return { outcome: "disabled" };

  await c.env.DB
    .prepare("UPDATE credentials SET counter = ?, last_used_at = ? WHERE tenant_id = ? AND id = ?")
    .bind(result.authenticationInfo.newCounter, Date.now(), tenantId, known.credential.id)
    .run();
  const attachment = response.authenticatorAttachment === "platform" ||
    response.authenticatorAttachment === "cross-platform" ? response.authenticatorAttachment : null;
  const created = await createSession(c, tenantId, slug, known.userId, known.credential.id, attachment);
  return created ? { outcome: "ok" } : { outcome: "disabled" };
}
