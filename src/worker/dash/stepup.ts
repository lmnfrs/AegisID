import { Hono } from "hono";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { expectedOrigin } from "../lib/origin";
import { authRateLimit } from "../lib/ratelimit";
import { STEPUP_TTL_MS } from "../lib/stepup";
import {
  credentialsOf,
  errorMessage,
  findCredential,
  isObject,
  readBody,
  saveChallenge,
  takeChallenge,
} from "../lib/webauthn-db";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";

// Step-up for sensitive actions, mounted at /t/:slug/api/v1/dash/stepup (behind requireSession).
// The user proves possession of one of their own passkeys; a 5 minute window then opens on the
// session (sessions.stepup_until). Routes that need it add requireStepUp from ../lib/stepup.
// See docs/adr/0009-passkey-management.md.
export const stepup = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;

function serverError(c: { json: (b: unknown, s: 500, h: typeof NO_STORE) => Response }, msg: string, error: unknown) {
  console.error(JSON.stringify({ msg, error: errorMessage(error) }));
  return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
}

// Whether the window is open, so a page can decide between acting and sending the user to /stepup.
stepup.get("/", async (c) => {
  const { tenantId, idHash } = c.get("session");
  try {
    const row = await c.env.DB
      .prepare("SELECT stepup_until FROM sessions WHERE id_hash = ? AND tenant_id = ?")
      .bind(idHash, tenantId)
      .first<{ stepup_until: number | null }>();
    const until = row?.stepup_until ?? 0;
    return c.json(until > Date.now() ? { ok: true, open: true, expiresAt: until } : { ok: true, open: false }, 200, NO_STORE);
  } catch (error) {
    return serverError(c, "dash stepup status failed", error);
  }
});

// Challenge restricted to the user's own credentials.
stepup.post("/options", authRateLimit, async (c) => {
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
    return serverError(c, "dash stepup options failed", error);
  }
});

stepup.post("/verify", authRateLimit, async (c) => {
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
    return serverError(c, "dash stepup verify failed", error);
  }
});
