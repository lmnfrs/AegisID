import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { authRateLimit } from "../lib/ratelimit";
import {
  errorMessage,
  findCredentialByHandle,
  isObject,
  readBody,
  saveLoginChallenge,
  takeLoginChallenge,
} from "../lib/webauthn-db";
import { ACCOUNT_DISABLED, completeSignIn, requireJson } from "./shared";

// Tenant-neutral passkey sign-in (ADR 0014). Mounted at /api/v1/login on the root app, outside
// /t/:slug. The passkey decides the tenant; the request never names one. The result is an ordinary
// session for that one tenant.
export const neutralLogin = new Hono<{ Bindings: Env }>();

// Every refusal looks the same, so the answer does not say which check failed.
const FAILED = { ok: false, error: "Sign-in failed" } as const;

// A real assertion is a few kilobytes at most. A credential ID is at most 1023 bytes and a user
// handle at most 64, so these are their longest base64url forms.
const BODY_MAX = 16 * 1024;
const CREDENTIAL_ID_MAX = 1364;
const USER_HANDLE_MAX = 86;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

function base64url(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && BASE64URL.test(value);
}

neutralLogin.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

neutralLogin.post("/options", authRateLimit, async (c) => {
  try {
    // Empty allowCredentials = discoverable credential flow. No input is read.
    const options = await generateAuthenticationOptions({
      rpID: c.env.RP_ID,
      allowCredentials: [],
      userVerification: "required",
    });
    const challengeId = await saveLoginChallenge(c.env.DB, options.challenge);
    return c.json({ challengeId, options });
  } catch (error) {
    console.error(JSON.stringify({ msg: "neutral login options failed", error: errorMessage(error) }));
    return c.json(FAILED, 500);
  }
});

neutralLogin.post(
  "/verify",
  authRateLimit,
  requireJson,
  bodyLimit({ maxSize: BODY_MAX, onError: (c) => c.json(FAILED, 400) }),
  async (c) => {
    try {
      const body = await readBody(c.req.raw);
      const response = body.response;
      if (!base64url(body.challengeId, 64) || !isObject(response) || !isObject(response.response)) {
        return c.json(FAILED, 400);
      }
      const userHandle = response.response.userHandle;
      if (!base64url(response.id, CREDENTIAL_ID_MAX) || !base64url(userHandle, USER_HANDLE_MAX)) {
        return c.json(FAILED, 400);
      }
      let handle: Uint8Array<ArrayBuffer>;
      try {
        handle = isoBase64URL.toBuffer(userHandle);
      } catch {
        return c.json(FAILED, 400);
      }

      const challenge = await takeLoginChallenge(c.env.DB, body.challengeId);
      if (!challenge) return c.json(FAILED, 400);
      const found = await findCredentialByHandle(c.env.DB, response.id, handle);
      if (!found) return c.json(FAILED, 400);

      const result = await completeSignIn(c, {
        tenantId: found.tenantId,
        slug: found.slug,
        known: found.known,
        response: response as unknown as AuthenticationResponseJSON,
        challenge,
      });
      if (result.outcome === "disabled") return c.json(ACCOUNT_DISABLED, 403);
      if (result.outcome !== "ok") {
        if (result.outcome === "invalid") {
          console.warn(JSON.stringify({ msg: "neutral login rejected", error: errorMessage(result.error) }));
        }
        return c.json(FAILED, 400);
      }
      return c.json({ ok: true, slug: found.slug, username: found.known.username });
    } catch (error) {
      console.error(JSON.stringify({ msg: "neutral login verify failed", error: errorMessage(error) }));
      return c.json(FAILED, 500);
    }
  },
);
