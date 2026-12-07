import { Hono } from "hono";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { expectedOrigin } from "../lib/origin";
import { authRateLimit } from "../lib/ratelimit";
import {
  credentialsOf,
  errorMessage,
  findCredential,
  isObject,
  parseTransports,
  readBody,
  saveChallenge,
  takeChallenge,
  toBytes,
} from "../lib/webauthn-db";
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";

// Signed-in passkey management. Mounted under the `dash` router, so requireSession has already
// run: every query below is scoped to c.get("session") tenant and user, never to request input.
//
// Adding a passkey needs a step-up: an assertion from an existing passkey of the same user opens a
// 5 minute window on the session (reauth/verify), so a stolen session cookie alone cannot plant a
// persistent credential. Revoking never removes
// the user's last passkey.
export const passkeys = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
const NICKNAME_MAX = 64;

function parseNickname(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const nickname = value.trim();
  return nickname.length >= 1 && nickname.length <= NICKNAME_MAX ? nickname : null;
}

function serverError(c: { json: (b: unknown, s: 500, h: typeof NO_STORE) => Response }, msg: string, error: unknown) {
  console.error(JSON.stringify({ msg, error: errorMessage(error) }));
  return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
}

passkeys.get("/passkeys", async (c) => {
  const { tenantId, userId } = c.get("session");
  try {
    const { results } = await c.env.DB
      .prepare(
        "SELECT id, nickname, transports, created_at, last_used_at FROM credentials " +
          "WHERE tenant_id = ? AND user_id = ? ORDER BY created_at DESC, id",
      )
      .bind(tenantId, userId)
      .all<{
        id: string;
        nickname: string | null;
        transports: string | null;
        created_at: number;
        last_used_at: number | null;
      }>();

    return c.json(
      {
        ok: true,
        passkeys: results.map((credential) => {
          let transports: string[] = [];
          try {
            transports = parseTransports(credential.transports) ?? [];
          } catch {
            // Malformed stored value: treat as unknown rather than failing the whole list.
          }
          return {
            id: credential.id,
            nickname: credential.nickname,
            transports,
            createdAt: credential.created_at,
            lastUsedAt: credential.last_used_at,
          };
        }),
      },
      200,
      NO_STORE,
    );
  } catch (error) {
    return serverError(c, "dash passkeys failed", error);
  }
});

passkeys.patch("/passkeys/:id", authRateLimit, async (c) => {
  const { tenantId, userId } = c.get("session");
  const body = await readBody(c.req.raw);
  const nickname = parseNickname(body.nickname);
  if (!nickname) {
    return c.json({ ok: false, error: `nickname must be 1-${NICKNAME_MAX} characters` }, 400, NO_STORE);
  }
  try {
    const result = await c.env.DB
      .prepare("UPDATE credentials SET nickname = ? WHERE tenant_id = ? AND user_id = ? AND id = ?")
      .bind(nickname, tenantId, userId, c.req.param("id"))
      .run();
    if (!result.meta.changes) return c.json({ ok: false, error: "Not found" }, 404, NO_STORE);
    return c.json({ ok: true, nickname }, 200, NO_STORE);
  } catch (error) {
    return serverError(c, "dash passkey rename failed", error);
  }
});

passkeys.delete("/passkeys/:id", authRateLimit, async (c) => {
  const { tenantId, userId } = c.get("session");
  const id = c.req.param("id");
  try {
    // One statement, so the count check and the delete cannot interleave with a concurrent revoke.
    const result = await c.env.DB
      .prepare(
        "DELETE FROM credentials WHERE tenant_id = ? AND user_id = ? AND id = ? " +
          "AND (SELECT COUNT(*) FROM credentials WHERE tenant_id = ? AND user_id = ?) > 1",
      )
      .bind(tenantId, userId, id, tenantId, userId)
      .run();
    if (result.meta.changes) return c.json({ ok: true }, 200, NO_STORE);

    const exists = await c.env.DB
      .prepare("SELECT 1 AS found FROM credentials WHERE tenant_id = ? AND user_id = ? AND id = ?")
      .bind(tenantId, userId, id)
      .first();
    if (!exists) return c.json({ ok: false, error: "Not found" }, 404, NO_STORE);
    return c.json({ ok: false, error: "Cannot remove your only passkey" }, 409, NO_STORE);
  } catch (error) {
    return serverError(c, "dash passkey revoke failed", error);
  }
});

const STEPUP_TTL_MS = 5 * 60 * 1000;

// True while the session's step-up window is open (set by reauth/verify, never by the client).
async function stepUpOpen(db: D1Database, tenantId: string, idHash: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS open FROM sessions WHERE id_hash = ? AND tenant_id = ? AND stepup_until > ?")
    .bind(idHash, tenantId, Date.now())
    .first();
  return !!row;
}

const STEPUP_REQUIRED = { ok: false, error: "Confirm with an existing passkey first" } as const;

// Step 1 of adding a passkey: challenge restricted to the user's existing passkeys.
passkeys.post("/passkeys/reauth/options", authRateLimit, async (c) => {
  const { tenantId, userId } = c.get("session");
  try {
    const allowCredentials = await credentialsOf(c.env.DB, tenantId, userId);
    const options = await generateAuthenticationOptions({
      rpID: c.env.RP_ID,
      allowCredentials,
      userVerification: "required",
    });
    const challengeId = await saveChallenge(c.env.DB, tenantId, options.challenge, "login", userId);
    return c.json({ ok: true, challengeId, options }, 200, NO_STORE);
  } catch (error) {
    return serverError(c, "dash passkey reauth options failed", error);
  }
});

// Step 2: verify the assertion and open a 5 minute step-up window on this session. The window is
// stored on the session row, so logout or session expiry closes it. It is not consumed by one add.
passkeys.post("/passkeys/reauth/verify", authRateLimit, async (c) => {
  const { tenantId, userId, idHash } = c.get("session");
  const body = await readBody(c.req.raw);
  if (!isObject(body.response)) return c.json({ ok: false, error: "response is required" }, 400, NO_STORE);
  const response = body.response as unknown as AuthenticationResponseJSON;

  try {
    const stored = await takeChallenge(c.env.DB, body.challengeId, tenantId, "login");
    if (!stored || stored.userId !== userId) {
      return c.json({ ok: false, error: "Unknown, expired or already used challenge" }, 400, NO_STORE);
    }
    const known = typeof response.id === "string"
      ? await findCredential(c.env.DB, tenantId, response.id)
      : null;
    if (!known || known.userId !== userId) {
      return c.json({ ok: false, error: "Reauthentication failed" }, 403, NO_STORE);
    }
    const verified = await verifyAuthenticationResponse({
      response,
      expectedChallenge: stored.challenge,
      expectedOrigin: expectedOrigin(c.env.RP_ORIGIN, c.req.url),
      expectedRPID: c.env.RP_ID,
      credential: known.credential,
      requireUserVerification: true,
    }).catch(() => null);
    if (!verified?.verified) {
      return c.json({ ok: false, error: "Reauthentication failed" }, 403, NO_STORE);
    }

    const now = Date.now();
    const expiresAt = now + STEPUP_TTL_MS;
    await c.env.DB.batch([
      c.env.DB
        .prepare("UPDATE credentials SET counter = ?, last_used_at = ? WHERE tenant_id = ? AND id = ?")
        .bind(verified.authenticationInfo.newCounter, now, tenantId, known.credential.id),
      c.env.DB
        .prepare("UPDATE sessions SET stepup_until = ? WHERE id_hash = ? AND tenant_id = ?")
        .bind(expiresAt, idHash, tenantId),
    ]);
    return c.json({ ok: true, expiresAt }, 200, NO_STORE);
  } catch (error) {
    return serverError(c, "dash passkey reauth verify failed", error);
  }
});

// Step 3: registration options, only while the step-up window is open.
passkeys.post("/passkeys/register/options", authRateLimit, async (c) => {
  const { tenantId, userId, username, idHash } = c.get("session");
  try {
    if (!(await stepUpOpen(c.env.DB, tenantId, idHash))) return c.json(STEPUP_REQUIRED, 403, NO_STORE);

    const handle = await c.env.DB
      .prepare("SELECT user_handle FROM users WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, userId)
      .first<{ user_handle: unknown }>();
    if (!handle) return c.json({ ok: false, error: "Unauthorized" }, 401, NO_STORE);

    const existing = await credentialsOf(c.env.DB, tenantId, userId);
    const options = await generateRegistrationOptions({
      rpName: c.env.RP_NAME,
      rpID: c.env.RP_ID,
      userName: username,
      userID: toBytes(handle.user_handle),
      attestationType: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      excludeCredentials: existing,
    });
    const challengeId = await saveChallenge(c.env.DB, tenantId, options.challenge, "register", userId);
    return c.json({ ok: true, challengeId, options }, 200, NO_STORE);
  } catch (error) {
    return serverError(c, "dash passkey register options failed", error);
  }
});

passkeys.post("/passkeys/register/verify", authRateLimit, async (c) => {
  const { tenantId, userId, idHash } = c.get("session");
  const body = await readBody(c.req.raw);
  const nickname = parseNickname(body.nickname);
  if (!nickname) {
    return c.json({ ok: false, error: `nickname must be 1-${NICKNAME_MAX} characters` }, 400, NO_STORE);
  }
  if (!isObject(body.response)) return c.json({ ok: false, error: "response is required" }, 400, NO_STORE);
  const response = body.response as unknown as RegistrationResponseJSON;

  try {
    if (!(await stepUpOpen(c.env.DB, tenantId, idHash))) return c.json(STEPUP_REQUIRED, 403, NO_STORE);
    const stored = await takeChallenge(c.env.DB, body.challengeId, tenantId, "register");
    if (!stored || stored.userId !== userId) {
      return c.json({ ok: false, error: "Unknown, expired or already used challenge" }, 400, NO_STORE);
    }
    const result = await verifyRegistrationResponse({
      response,
      expectedChallenge: stored.challenge,
      expectedOrigin: expectedOrigin(c.env.RP_ORIGIN, c.req.url),
      expectedRPID: c.env.RP_ID,
      requireUserVerification: true,
    }).catch(() => null);
    if (!result?.verified) {
      return c.json({ ok: false, error: "Registration not verified" }, 400, NO_STORE);
    }

    const { credential } = result.registrationInfo;
    const createdAt = Date.now();
    try {
      await c.env.DB
        .prepare(
          "INSERT INTO credentials (id, tenant_id, user_id, public_key, counter, transports, created_at, nickname) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          credential.id,
          tenantId,
          userId,
          credential.publicKey,
          credential.counter,
          credential.transports ? JSON.stringify(credential.transports) : null,
          createdAt,
          nickname,
        )
        .run();
    } catch (error) {
      if (/UNIQUE|constraint/i.test(errorMessage(error))) {
        return c.json({ ok: false, error: "Passkey already registered" }, 409, NO_STORE);
      }
      throw error;
    }
    return c.json(
      {
        ok: true,
        passkey: {
          id: credential.id,
          nickname,
          transports: credential.transports ?? [],
          createdAt,
          lastUsedAt: null,
        },
      },
      200,
      NO_STORE,
    );
  } catch (error) {
    return serverError(c, "dash passkey register verify failed", error);
  }
});
