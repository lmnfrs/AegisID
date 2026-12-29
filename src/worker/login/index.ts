import { Hono } from "hono";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { expectedOrigin } from "../lib/origin";
import { authRateLimit } from "../lib/ratelimit";
import { createSession, destroySession } from "../lib/session";
import {
  credentialsOf,
  errorMessage,
  findCredential,
  findTenantId,
  isObject,
  readBody,
  saveChallenge,
  takeChallenge,
  validSlug,
} from "../lib/webauthn-db";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";

// Passkey sign-in for the tenant portal. Mounted under /t/:slug/api/v1/login by
// src/worker/index.ts. Successful sign-in sets a server-side session cookie (see ../lib/session.ts);
// no token is returned in the body.
export const login = new Hono<{ Bindings: Env }>();

const ACCOUNT_DISABLED = {
  ok: false,
  code: "ACCOUNT_DISABLED",
  error: "This account has been disabled. Contact your administrator.",
} as const;

function parseUsername(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const username = value.trim();
  return username.length >= 1 && username.length <= 64 ? username : null;
}

login.post("/options", authRateLimit, async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);

  const body = await readBody(c.req.raw);
  let username: string | undefined;
  if (body.username !== undefined && body.username !== null && body.username !== "") {
    const parsed = parseUsername(body.username);
    if (!parsed) return c.json({ ok: false, error: "username must be 1-64 characters" }, 400);
    username = parsed;
  }

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json({ ok: false, error: "Unknown tenant" }, 404);

    let userId: string | undefined;
    if (username) {
      const row = await c.env.DB
        .prepare("SELECT id FROM users WHERE tenant_id = ? AND username = ?")
        .bind(tenantId, username)
        .first<{ id: string }>();
      userId = row?.id;
    }

    // Empty allowCredentials = discoverable credential flow. An unknown username
    // yields no userId, so the challenge is not bound to any user.
    const allowCredentials = userId ? await credentialsOf(c.env.DB, tenantId, userId) : [];

    const options = await generateAuthenticationOptions({
      rpID: c.env.RP_ID,
      allowCredentials,
      userVerification: "required",
    });

    const challengeId = await saveChallenge(c.env.DB, tenantId, options.challenge, "login", userId);
    return c.json({ challengeId, options });
  } catch (error) {
    console.error(JSON.stringify({ msg: "login options failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Sign-in failed" }, 500);
  }
});

login.post("/verify", authRateLimit, async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);

  const body = await readBody(c.req.raw);
  if (!isObject(body.response)) return c.json({ ok: false, error: "response is required" }, 400);
  const response = body.response as unknown as AuthenticationResponseJSON;

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json({ ok: false, error: "Unknown tenant" }, 404);
    const stored = await takeChallenge(c.env.DB, body.challengeId, tenantId, "login");
    if (!stored) {
      return c.json({ ok: false, error: "Unknown, expired or already used challenge" }, 400);
    }

    const known = typeof response.id === "string"
      ? await findCredential(c.env.DB, tenantId, response.id)
      : null;
    if (!known) return c.json({ ok: false, error: "Unknown credential" }, 400);
    if (stored.userId && stored.userId !== known.userId) {
      return c.json({ ok: false, error: "Credential does not belong to this username" }, 400);
    }
    const presentedHandle = response.response?.userHandle;
    if (presentedHandle !== undefined && presentedHandle !== null) {
      if (presentedHandle !== isoBase64URL.fromBuffer(known.userHandle)) {
        return c.json({ ok: false, error: "User handle does not match credential" }, 400);
      }
    }

    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: stored.challenge,
      expectedOrigin: expectedOrigin(c.env.RP_ORIGIN, c.req.url),
      expectedRPID: c.env.RP_ID,
      credential: known.credential,
      requireUserVerification: true,
    });
    if (!result.verified) return c.json({ ok: false, error: "Authentication not verified" }, 400);
    // Answered only after a valid assertion, so the response does not reveal suspension to anyone else.
    if (!known.active) return c.json(ACCOUNT_DISABLED, 403);

    await c.env.DB
      .prepare(
        "UPDATE credentials SET counter = ?, last_used_at = ? WHERE tenant_id = ? AND id = ?",
      )
      .bind(result.authenticationInfo.newCounter, Date.now(), tenantId, known.credential.id)
      .run();
    const attachment = response.authenticatorAttachment === "platform" ||
      response.authenticatorAttachment === "cross-platform" ? response.authenticatorAttachment : null;
    const created = await createSession(c, tenantId, known.userId, known.credential.id, attachment);
    if (!created) return c.json(ACCOUNT_DISABLED, 403);
    return c.json({ ok: true, username: known.username });
  } catch (error) {
    console.error(JSON.stringify({ msg: "login verify failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Sign-in failed" }, 500);
  }
});

login.post("/logout", async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);
  const tenantId = await findTenantId(c.env.DB, slug);
  if (!tenantId) return c.json({ ok: false, error: "Unknown tenant" }, 404);
  await destroySession(c, tenantId);
  return c.json({ ok: true });
});
