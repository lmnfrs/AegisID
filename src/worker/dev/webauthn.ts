import { Hono } from "hono";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import {
    generateAuthenticationOptions,
    generateRegistrationOptions,
    verifyAuthenticationResponse,
    verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { DASHBOARD_AUDIENCE, signAccessToken } from "../lib/jwt";
import { expectedOrigin } from "../lib/origin";
import { authRateLimit } from "../lib/ratelimit";
import { requireTurnstile } from "../lib/turnstile";
import {
  credentialsOf,
  errorMessage,
  findCredential,
  findTenantId,
  isObject,
  readBody,
  saveChallenge,
  takeChallenge,
  toBytes,
  validSlug,
} from "../lib/webauthn-db";
import type {
    AuthenticationResponseJSON,
    RegistrationResponseJSON,
} from "@simplewebauthn/server";

// DEV-ONLY passkey register / sign-in test. Mounted under /t/:slug/api/v1/dev/auth
// by src/worker/index.ts.
//
// - State lives in D1 (tables from migrations/0001_init.sql): tenants, users,
//   credentials and webauthn_challenges, all keyed by UUID.
// - login/verify returns a short-lived access token (see ../lib/jwt.ts). No session or
//   cookie is set, and no route verifies the token yet.
export const auth = new Hono<{ Bindings: Env }>();

// Returns the stored user id and handle, creating the user if needed; concurrent callers converge.
async function getOrCreateUser(
  db: D1Database,
  tenantId: string,
  username: string,
): Promise<{ id: string; userHandle: Uint8Array<ArrayBuffer> }> {
  const fresh = crypto.getRandomValues(new Uint8Array(32));
  await db
    .prepare(
      "INSERT INTO users (id, tenant_id, username, user_handle, created_at) VALUES (?, ?, ?, ?, ?) " +
        "ON CONFLICT (tenant_id, username) DO NOTHING",
    )
    .bind(crypto.randomUUID(), tenantId, username, fresh, Date.now())
    .run();
  const row = await db
    .prepare("SELECT id, user_handle FROM users WHERE tenant_id = ? AND username = ?")
    .bind(tenantId, username)
    .first<{ id: string; user_handle: unknown }>();
  if (!row) throw new Error("User row missing after insert");
  return { id: row.id, userHandle: toBytes(row.user_handle) };
}

function parseUsername(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const username = value.trim();
  return username.length >= 1 && username.length <= 64 ? username : null;
}

auth.post("/register/options", authRateLimit, requireTurnstile("passkey_register"), async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);

  const body = await readBody(c.req.raw);
  const username = parseUsername(body.username);
  if (!username) return c.json({ ok: false, error: "username must be 1-64 characters" }, 400);

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json({ ok: false, error: "Unknown tenant" }, 404);
    const user = await getOrCreateUser(c.env.DB, tenantId, username);
    const existing = await credentialsOf(c.env.DB, tenantId, user.id);

    const options = await generateRegistrationOptions({
      rpName: c.env.RP_NAME,
      rpID: c.env.RP_ID,
      userName: username,
      userID: user.userHandle,
      attestationType: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      excludeCredentials: existing,
    });

    const challengeId = await saveChallenge(c.env.DB, tenantId, options.challenge, "register", user.id);
    return c.json({ challengeId, options });
  } catch (error) {
    return c.json({ ok: false, error: errorMessage(error) }, 500);
  }
});

auth.post("/register/verify", async (c) => {
  const slug = c.req.param("slug") ?? "";
  if (!validSlug(slug)) return c.json({ ok: false, error: "Invalid tenant slug" }, 400);

  const body = await readBody(c.req.raw);
  if (!isObject(body.response)) return c.json({ ok: false, error: "response is required" }, 400);
  const response = body.response as unknown as RegistrationResponseJSON;

  try {
    const tenantId = await findTenantId(c.env.DB, slug);
    if (!tenantId) return c.json({ ok: false, error: "Unknown tenant" }, 404);
    const stored = await takeChallenge(c.env.DB, body.challengeId, tenantId, "register");
    if (!stored || !stored.userId) {
      return c.json({ ok: false, error: "Unknown, expired or already used challenge" }, 400);
    }

    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: stored.challenge,
      expectedOrigin: expectedOrigin(c.env.RP_ORIGIN, c.req.url),
      expectedRPID: c.env.RP_ID,
      requireUserVerification: true,
    });
    if (!result.verified) return c.json({ ok: false, error: "Registration not verified" }, 400);

    const { credential } = result.registrationInfo;
    await c.env.DB
      .prepare(
        "INSERT INTO credentials (id, tenant_id, user_id, public_key, counter, transports, created_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        credential.id,
        tenantId,
        stored.userId,
        credential.publicKey,
        credential.counter,
        credential.transports ? JSON.stringify(credential.transports) : null,
        Date.now(),
      )
      .run();
    return c.json({ ok: true, credentialId: credential.id });
  } catch (error) {
    return c.json({ ok: false, error: errorMessage(error) }, 500);
  }
});

auth.post("/login/options", authRateLimit, requireTurnstile("passkey_login"), async (c) => {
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
    return c.json({ ok: false, error: errorMessage(error) }, 500);
  }
});

auth.post("/login/verify", async (c) => {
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

    await c.env.DB
      .prepare(
        "UPDATE credentials SET counter = ?, last_used_at = ? WHERE tenant_id = ? AND id = ?",
      )
      .bind(result.authenticationInfo.newCounter, Date.now(), tenantId, known.credential.id)
      .run();
    // Dev-only: this route is mounted only when showDev, so the token is never issued in production.
    const { token, expiresAt } = await signAccessToken(c.env, {
      issuer: `${new URL(c.req.url).origin}/t/${slug}`,
      audience: DASHBOARD_AUDIENCE,
      userId: known.userId,
      username: known.username,
    });
    return c.json({ ok: true, username: known.username, token, expiresAt });
  } catch (error) {
    return c.json({ ok: false, error: errorMessage(error) }, 500);
  }
});
