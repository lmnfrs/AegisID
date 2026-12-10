import { SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { sha256 } from "../src/worker/lib/crypto";
import { totpCode, totpStep } from "../src/worker/lib/totp";
import {
  createBarrierDb,
  createDeferred,
  createSqlTrace,
  recordEvidence,
} from "./helpers/barrier";
import {
  TEST_ORIGIN,
  TEST_RP_ID,
  buildTestEnv,
  createPkcePair,
  dispatchWorker,
  ensureMigrated,
  getBaseEnv,
  installTurnstileMock,
  seedCredential,
  seedOidcClient,
  seedRecoveryToken,
  seedSession,
  seedTenant,
  seedUser,
  waitForSafeTotpWindow,
} from "./helpers/setup";
import {
  buildAuthenticationResponse,
  buildRegistrationResponse,
  createSoftwareAuthenticator,
} from "./helpers/webauthn";

describe("Group A — Protected Atomic Operations (RC-01, RC-02, RC-03, RC-05, RC-07, RC-08, RC-09a)", () => {
  beforeAll(async () => {
    await ensureMigrated();
    installTurnstileMock();
  });

  it("RC-01: OIDC authorization code is single-use across 10 concurrent /oidc/token requests", async () => {
    const slug = "rc01-oidc-token";
    const tenantId = await seedTenant(slug);
    const user = await seedUser({ tenantId, username: "alice" });
    const client = await seedOidcClient({
      tenantId,
      clientId: "app-rc01",
      redirectUri: "https://rp.example.com/cb",
    });
    const session = await seedSession({ tenantId, userId: user.userId });
    const pkce = await createPkcePair();

    const authUrl = new URL(`${TEST_ORIGIN}/t/${slug}/api/v1/oidc/authorize`);
    authUrl.searchParams.set("client_id", client.clientId);
    authUrl.searchParams.set("redirect_uri", client.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "1");
    authUrl.searchParams.set("state", "st-rc01");
    authUrl.searchParams.set("code_challenge", pkce.challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");

    const authRes = await SELF.fetch(authUrl.toString(), {
      headers: { cookie: session.cookieHeader },
      redirect: "manual",
    });
    expect(authRes.status).toBe(302);
    const location = authRes.headers.get("location");
    expect(location).toBeTruthy();
    const code = new URL(location!).searchParams.get("code");
    expect(code).toBeTruthy();

    const formBody = new URLSearchParams({
      grant_type: "authorization_code",
      code: code!,
      redirect_uri: client.redirectUri,
      client_id: client.clientId,
      code_verifier: pkce.verifier,
    }).toString();

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/oidc/token`, {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            "cf-connecting-ip": `10.1.0.${idx + 1}`,
          },
          body: formBody,
        }),
      ),
    );

    const statuses = responses.map((r) => r.status);
    const bodies = await Promise.all(
      responses.map((r) => r.json() as Promise<Record<string, unknown>>),
    );
    const okCount = statuses.filter((s) => s === 200).length;
    const invalidGrantCount = bodies.filter((b) => b.error === "invalid_grant").length;

    const db = getBaseEnv().DB;
    const remaining = await db
      .prepare("SELECT COUNT(*) AS cnt FROM auth_codes WHERE tenant_id = ?")
      .bind(tenantId)
      .first<{ cnt: number }>();

    recordEvidence({
      caseId: "RC-01",
      group: "A",
      mode: "Black-box Burst (10x SELF.fetch)",
      statuses,
      okCount,
      invalidGrantCount,
      remainingAuthCodes: remaining?.cnt ?? -1,
    });

    expect(okCount).toBe(1);
    expect(statuses.filter((s) => s === 400).length).toBe(9);
    expect(invalidGrantCount).toBe(9);
    expect(remaining?.cnt).toBe(0);
  });

  it("RC-02a: WebAuthn login challenge is single-use across 5 concurrent /login/verify requests", async () => {
    const slug = "rc02a-login-challenge";
    const tenantId = await seedTenant(slug);
    const user = await seedUser({ tenantId, username: "alice" });
    const authn = await createSoftwareAuthenticator();
    await seedCredential({ tenantId, userId: user.userId, authenticator: authn, counter: 1 });

    const optRes = await SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/login/options`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "10.2.0.100" },
      body: JSON.stringify({ username: "alice" }),
    });
    expect(optRes.status).toBe(200);
    const optBody = (await optRes.json()) as {
      challengeId: string;
      options: { challenge: string };
    };

    const assertion = await buildAuthenticationResponse({
      authenticator: authn,
      challenge: optBody.options.challenge,
      origin: TEST_ORIGIN,
      rpId: TEST_RP_ID,
      signCount: 2,
      userHandle: user.userHandle,
    });

    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/login/verify`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-connecting-ip": `10.2.0.${idx + 1}`,
          },
          body: JSON.stringify({ challengeId: optBody.challengeId, response: assertion }),
        }),
      ),
    );

    const statuses = responses.map((r) => r.status);
    const remaining = await getBaseEnv()
      .DB.prepare("SELECT COUNT(*) AS cnt FROM webauthn_challenges WHERE id = ?")
      .bind(optBody.challengeId)
      .first<{ cnt: number }>();

    recordEvidence({
      caseId: "RC-02a",
      group: "A",
      mode: "Black-box Burst (5x SELF.fetch)",
      statuses,
      remainingChallenges: remaining?.cnt ?? -1,
    });

    expect(statuses.filter((s) => s === 200).length).toBe(1);
    expect(statuses.filter((s) => s === 400).length).toBe(4);
    expect(remaining?.cnt).toBe(0);
  });

  it("RC-02b: WebAuthn step-up challenge is single-use across 5 concurrent /dash/stepup/verify requests", async () => {
    const slug = "rc02b-stepup-challenge";
    const tenantId = await seedTenant(slug);
    const user = await seedUser({ tenantId, username: "alice" });
    const authn = await createSoftwareAuthenticator();
    await seedCredential({ tenantId, userId: user.userId, authenticator: authn, counter: 1 });
    const session = await seedSession({ tenantId, userId: user.userId, credentialId: authn.id });

    const optRes = await SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/stepup/options`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookieHeader,
        "cf-connecting-ip": "10.2.1.100",
      },
      body: JSON.stringify({}),
    });
    expect(optRes.status).toBe(200);
    const optBody = (await optRes.json()) as {
      challengeId: string;
      options: { challenge: string };
    };

    const assertion = await buildAuthenticationResponse({
      authenticator: authn,
      challenge: optBody.options.challenge,
      origin: TEST_ORIGIN,
      rpId: TEST_RP_ID,
      signCount: 2,
      userHandle: user.userHandle,
    });

    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/stepup/verify`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: session.cookieHeader,
            "cf-connecting-ip": `10.2.1.${idx + 1}`,
          },
          body: JSON.stringify({ challengeId: optBody.challengeId, response: assertion }),
        }),
      ),
    );

    const statuses = responses.map((r) => r.status);
    const remaining = await getBaseEnv()
      .DB.prepare("SELECT COUNT(*) AS cnt FROM webauthn_challenges WHERE id = ?")
      .bind(optBody.challengeId)
      .first<{ cnt: number }>();

    recordEvidence({
      caseId: "RC-02b",
      group: "A",
      mode: "Black-box Burst (5x SELF.fetch)",
      statuses,
      remainingChallenges: remaining?.cnt ?? -1,
    });

    expect(statuses.filter((s) => s === 200).length).toBe(1);
    expect(statuses.filter((s) => s === 400).length).toBe(4);
    expect(remaining?.cnt).toBe(0);
  });

  it("RC-03: Same TOTP time-step on /recover allows at most 1 Recovery JWT across 5 concurrent requests", async () => {
    await waitForSafeTotpWindow(4000);
    const slug = "rc03-recover-same-step";
    const tenantId = await seedTenant(slug);
    const user = await seedUser({
      tenantId,
      username: "alice",
      email: "alice@example.com",
      withTotp: true,
    });
    const { rawToken, tokenId } = await seedRecoveryToken({
      tenantId,
      userId: user.userId,
      kind: "recover",
    });
    const code = await totpCode(user.totpSecret!, totpStep(Date.now()));

    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        dispatchWorker(
          new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/recover`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "cf-turnstile-response": "test-turnstile:recover",
              "cf-connecting-ip": `10.3.0.${idx + 1}`,
            },
            body: JSON.stringify({ token: rawToken, code }),
          }),
        ),
      ),
    );

    const statuses = responses.map((r) => r.status);
    const remaining = await getBaseEnv()
      .DB.prepare("SELECT COUNT(*) AS cnt FROM recovery_tokens WHERE id = ?")
      .bind(tokenId)
      .first<{ cnt: number }>();

    recordEvidence({
      caseId: "RC-03",
      group: "A",
      mode: "Black-box Burst (5x dispatchWorker)",
      statuses,
      remainingRecoveryTokens: remaining?.cnt ?? -1,
    });

    expect(statuses.filter((s) => s === 200).length).toBe(1);
    expect(statuses.filter((s) => s === 400).length).toBe(4);
    expect(remaining?.cnt).toBe(0);
  });

  it("RC-05: Concurrent DELETE of last 2 passkeys leaves exactly 1 passkey active", async () => {
    const slug = "rc05-last-passkey";
    const tenantId = await seedTenant(slug);
    const user = await seedUser({ tenantId, username: "alice" });
    const authA = await createSoftwareAuthenticator();
    const authB = await createSoftwareAuthenticator();
    await seedCredential({ tenantId, userId: user.userId, authenticator: authA, nickname: "Key A" });
    await seedCredential({ tenantId, userId: user.userId, authenticator: authB, nickname: "Key B" });
    const session = await seedSession({
      tenantId,
      userId: user.userId,
      credentialId: authA.id,
      stepupTtlMs: 300_000,
    });

    const [resA, resB] = await Promise.all([
      SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/${encodeURIComponent(authA.id)}`, {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
          cookie: session.cookieHeader,
          "cf-connecting-ip": "10.5.0.1",
        },
      }),
      SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/${encodeURIComponent(authB.id)}`, {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
          cookie: session.cookieHeader,
          "cf-connecting-ip": "10.5.0.2",
        },
      }),
    ]);

    const statuses = [resA.status, resB.status];
    const remaining = await getBaseEnv()
      .DB.prepare("SELECT COUNT(*) AS cnt FROM credentials WHERE tenant_id = ? AND user_id = ?")
      .bind(tenantId, user.userId)
      .first<{ cnt: number }>();

    recordEvidence({
      caseId: "RC-05",
      group: "A",
      mode: "Black-box Burst (2x SELF.fetch)",
      statuses,
      remainingCredentials: remaining?.cnt ?? -1,
    });

    expect(statuses.filter((s) => s === 200).length).toBe(1);
    expect(statuses.filter((s) => s === 409).length).toBe(1);
    expect(remaining?.cnt).toBe(1);
  });

  it("RC-07: Concurrent totp/enroll invalidates older pending attemptId before totp/confirm commits", async () => {
    const slug = "rc07-totp-enroll-confirm";
    const tenantId = await seedTenant(slug);
    const user = await seedUser({ tenantId, username: "alice" });
    const session = await seedSession({
      tenantId,
      userId: user.userId,
      stepupTtlMs: 300_000,
    });

    const enroll1Res = await SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/totp/enroll`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookieHeader,
        "cf-connecting-ip": "10.7.0.1",
      },
      body: JSON.stringify({}),
    });
    expect(enroll1Res.status).toBe(200);
    const enroll1 = (await enroll1Res.json()) as { attemptId: string; secret: string };

    // Decode base32 secret from enroll1 to produce a valid TOTP code for attemptId1
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0;
    let value = 0;
    const rawBytes: number[] = [];
    for (const ch of enroll1.secret) {
      const idx = alphabet.indexOf(ch);
      if (idx === -1) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        rawBytes.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    const secret1Bytes = new Uint8Array(rawBytes);
    const code1 = await totpCode(secret1Bytes, totpStep(Date.now()));

    const trace = createSqlTrace();
    const confirmReady = createDeferred();
    const enroll2Done = createDeferred();
    const realDb = getBaseEnv().DB;

    const confirmDb = createBarrierDb(realDb, trace, "Confirm-1", [
      {
        tag: "Confirm-1",
        op: "first",
        sqlIncludes: "FROM pending_totp",
        once: true,
        after: async () => {
          confirmReady.resolve();
          await enroll2Done.promise;
        },
      },
    ]);

    const enroll2Db = createBarrierDb(realDb, trace, "Enroll-2", []);

    const confirmPromise = dispatchWorker(
      new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/totp/confirm`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookieHeader,
          "cf-connecting-ip": "10.7.0.2",
        },
        body: JSON.stringify({ attemptId: enroll1.attemptId, code: code1 }),
      }),
      buildTestEnv({ DB: confirmDb }),
    );

    await confirmReady.promise;

    const enroll2Res = await dispatchWorker(
      new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/totp/enroll`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookieHeader,
          "cf-connecting-ip": "10.7.0.3",
        },
        body: JSON.stringify({}),
      }),
      buildTestEnv({ DB: enroll2Db }),
    );
    expect(enroll2Res.status).toBe(200);
    const enroll2 = (await enroll2Res.json()) as { attemptId: string };
    enroll2Done.resolve();

    const confirmRes = await confirmPromise;
    const confirmBody = (await confirmRes.json()) as Record<string, unknown>;

    const userRow = await realDb
      .prepare("SELECT totp_secret_enc, totp_enrolled_at FROM users WHERE id = ?")
      .bind(user.userId)
      .first<{ totp_secret_enc: unknown; totp_enrolled_at: number | null }>();
    const pendingRow = await realDb
      .prepare("SELECT attempt_id FROM pending_totp WHERE tenant_id = ? AND user_id = ?")
      .bind(tenantId, user.userId)
      .first<{ attempt_id: string }>();

    recordEvidence({
      caseId: "RC-07",
      group: "A",
      mode: "White-box Deterministic Barrier",
      confirmStatus: confirmRes.status,
      confirmBody,
      userTotpEnrolledAt: userRow?.totp_enrolled_at ?? null,
      pendingAttemptId: pendingRow?.attempt_id ?? null,
      expectedNewAttemptId: enroll2.attemptId,
      trace: trace.entries,
    });

    expect(confirmRes.status).toBe(409);
    expect(userRow?.totp_enrolled_at).toBeNull();
    expect(pendingRow?.attempt_id).toBe(enroll2.attemptId);
  });

  it("RC-08a: Concurrent duplicate OIDC client registration returns 1x 201 and 4x 409 without orphan scopes or events", async () => {
    const slug = "rc08a-admin-services";
    const tenantId = await seedTenant(slug);
    const admin = await seedUser({ tenantId, username: "admin", role: "admin" });
    const session = await seedSession({ tenantId, userId: admin.userId });

    const payload = JSON.stringify({
      name: "Portal App",
      clientId: "portal-app",
      redirectUri: "https://portal.example.com/callback",
      scopeIds: [0, 1, 2],
    });

    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/admin/services`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: session.cookieHeader,
            "cf-connecting-ip": `10.8.0.${idx + 1}`,
          },
          body: payload,
        }),
      ),
    );

    const statuses = responses.map((r) => r.status);
    const db = getBaseEnv().DB;
    const clients = await db
      .prepare("SELECT COUNT(*) AS cnt FROM oidc_clients WHERE tenant_id = ?")
      .bind(tenantId)
      .first<{ cnt: number }>();
    const scopes = await db
      .prepare("SELECT COUNT(*) AS cnt FROM oidc_client_scopes WHERE tenant_id = ?")
      .bind(tenantId)
      .first<{ cnt: number }>();
    const events = await db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM activity_events WHERE tenant_id = ? AND kind = 'oidc_client_registered'",
      )
      .bind(tenantId)
      .first<{ cnt: number }>();

    recordEvidence({
      caseId: "RC-08a",
      group: "A",
      mode: "Black-box Burst (5x SELF.fetch)",
      statuses,
      clientsCount: clients?.cnt ?? -1,
      scopesCount: scopes?.cnt ?? -1,
      eventsCount: events?.cnt ?? -1,
    });

    expect(statuses.filter((s) => s === 201).length).toBe(1);
    expect(statuses.filter((s) => s === 409).length).toBe(4);
    expect(statuses.filter((s) => s === 500).length).toBe(0);
    expect(clients?.cnt).toBe(1);
    expect(scopes?.cnt).toBe(3);
    expect(events?.cnt).toBe(1);
  });

  it("RC-08b: Two users concurrently verifying the same email address return 1x 200 and 1x 409", async () => {
    const slug = "rc08b-email-verify";
    const tenantId = await seedTenant(slug);
    const u1 = await seedUser({ tenantId, username: "u1" });
    const u2 = await seedUser({ tenantId, username: "u2" });
    const targetEmail = "shared@example.com";
    const t1 = await seedRecoveryToken({
      tenantId,
      userId: u1.userId,
      kind: "verify_email",
      email: targetEmail,
    });
    const t2 = await seedRecoveryToken({
      tenantId,
      userId: u2.userId,
      kind: "verify_email",
      email: targetEmail,
    });

    const [r1, r2] = await Promise.all([
      dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/email/verify`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-turnstile-response": "test-turnstile:email_verify",
            "cf-connecting-ip": "10.8.1.1",
          },
          body: JSON.stringify({ token: t1.rawToken }),
        }),
      ),
      dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/email/verify`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-turnstile-response": "test-turnstile:email_verify",
            "cf-connecting-ip": "10.8.1.2",
          },
          body: JSON.stringify({ token: t2.rawToken }),
        }),
      ),
    ]);

    const statuses = [r1.status, r2.status];
    const holders = await getBaseEnv()
      .DB.prepare("SELECT COUNT(*) AS cnt FROM users WHERE tenant_id = ? AND email = ?")
      .bind(tenantId, targetEmail)
      .first<{ cnt: number }>();

    recordEvidence({
      caseId: "RC-08b",
      group: "A",
      mode: "Black-box Burst (2x dispatchWorker)",
      statuses,
      emailHoldersCount: holders?.cnt ?? -1,
    });

    expect(statuses.filter((s) => s === 200).length).toBe(1);
    expect(statuses.filter((s) => s === 409).length).toBe(1);
    expect(holders?.cnt).toBe(1);
  });

  it("RC-08c: Duplicate credential.id with two distinct registration challenges returns 1x 200 and 1x 409", async () => {
    const slug = "rc08c-dup-credential";
    const tenantId = await seedTenant(slug);
    const user = await seedUser({ tenantId, username: "alice" });
    const existingAuthn = await createSoftwareAuthenticator();
    await seedCredential({ tenantId, userId: user.userId, authenticator: existingAuthn });
    const session = await seedSession({
      tenantId,
      userId: user.userId,
      credentialId: existingAuthn.id,
      stepupTtlMs: 300_000,
    });

    const opt1Res = await SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/register/options`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookieHeader,
        "cf-connecting-ip": "10.8.2.10",
      },
      body: JSON.stringify({}),
    });
    const opt2Res = await SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/register/options`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookieHeader,
        "cf-connecting-ip": "10.8.2.11",
      },
      body: JSON.stringify({}),
    });
    expect(opt1Res.status).toBe(200);
    expect(opt2Res.status).toBe(200);

    const opt1 = (await opt1Res.json()) as { challengeId: string; options: { challenge: string } };
    const opt2 = (await opt2Res.json()) as { challengeId: string; options: { challenge: string } };

    const sharedAuthn = await createSoftwareAuthenticator();
    const reg1 = await buildRegistrationResponse({
      authenticator: sharedAuthn,
      challenge: opt1.options.challenge,
      origin: TEST_ORIGIN,
      rpId: TEST_RP_ID,
    });
    const reg2 = await buildRegistrationResponse({
      authenticator: sharedAuthn,
      challenge: opt2.options.challenge,
      origin: TEST_ORIGIN,
      rpId: TEST_RP_ID,
    });

    const [v1, v2] = await Promise.all([
      SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/register/verify`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookieHeader,
          "cf-connecting-ip": "10.8.2.1",
        },
        body: JSON.stringify({ challengeId: opt1.challengeId, nickname: "Key 1", response: reg1 }),
      }),
      SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/register/verify`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookieHeader,
          "cf-connecting-ip": "10.8.2.2",
        },
        body: JSON.stringify({ challengeId: opt2.challengeId, nickname: "Key 2", response: reg2 }),
      }),
    ]);

    const statuses = [v1.status, v2.status];
    const credCount = await getBaseEnv()
      .DB.prepare("SELECT COUNT(*) AS cnt FROM credentials WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, sharedAuthn.id)
      .first<{ cnt: number }>();

    recordEvidence({
      caseId: "RC-08c",
      group: "A",
      mode: "Black-box Burst (2x SELF.fetch with 2 challengeIds)",
      statuses,
      insertedSharedCredCount: credCount?.cnt ?? -1,
    });

    expect(statuses.filter((s) => s === 200).length).toBe(1);
    expect(statuses.filter((s) => s === 409).length).toBe(1);
    expect(statuses.filter((s) => s === 500).length).toBe(0);
    expect(credCount?.cnt).toBe(1);
  });

  it("RC-09a (Safe control): Concurrent /login/logout blocks /dash/totp/confirm via session join check", async () => {
    const slug = "rc09a-totp-vs-logout";
    const tenantId = await seedTenant(slug);
    const user = await seedUser({ tenantId, username: "alice" });
    const session = await seedSession({
      tenantId,
      userId: user.userId,
      stepupTtlMs: 300_000,
    });

    const enrollRes = await SELF.fetch(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/totp/enroll`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: session.cookieHeader,
        "cf-connecting-ip": "10.9.0.1",
      },
      body: JSON.stringify({}),
    });
    expect(enrollRes.status).toBe(200);
    const enroll = (await enrollRes.json()) as { attemptId: string; secret: string };

    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0;
    let value = 0;
    const rawBytes: number[] = [];
    for (const ch of enroll.secret) {
      const idx = alphabet.indexOf(ch);
      if (idx === -1) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        rawBytes.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    const code = await totpCode(new Uint8Array(rawBytes), totpStep(Date.now()));

    const trace = createSqlTrace();
    const confirmReady = createDeferred();
    const logoutDone = createDeferred();
    const realDb = getBaseEnv().DB;

    const confirmDb = createBarrierDb(realDb, trace, "TOTP-Confirm", [
      {
        tag: "TOTP-Confirm",
        op: "first",
        sqlIncludes: "FROM pending_totp",
        once: true,
        after: async () => {
          confirmReady.resolve();
          await logoutDone.promise;
        },
      },
    ]);
    const logoutDb = createBarrierDb(realDb, trace, "Logout", []);

    const confirmPromise = dispatchWorker(
      new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/totp/confirm`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: session.cookieHeader,
          "cf-connecting-ip": "10.9.0.2",
        },
        body: JSON.stringify({ attemptId: enroll.attemptId, code }),
      }),
      buildTestEnv({ DB: confirmDb }),
    );

    await confirmReady.promise;

    const logoutRes = await dispatchWorker(
      new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/login/logout`, {
        method: "POST",
        headers: {
          cookie: session.cookieHeader,
          "cf-connecting-ip": "10.9.0.3",
        },
      }),
      buildTestEnv({ DB: logoutDb }),
    );
    expect(logoutRes.status).toBe(200);
    logoutDone.resolve();

    const confirmRes = await confirmPromise;
    const userRow = await realDb
      .prepare("SELECT totp_enrolled_at FROM users WHERE id = ?")
      .bind(user.userId)
      .first<{ totp_enrolled_at: number | null }>();
    const sessRow = await realDb
      .prepare("SELECT COUNT(*) AS cnt FROM sessions WHERE tenant_id = ?")
      .bind(tenantId)
      .first<{ cnt: number }>();

    recordEvidence({
      caseId: "RC-09a",
      group: "A",
      mode: "White-box Deterministic Barrier",
      confirmStatus: confirmRes.status,
      logoutStatus: logoutRes.status,
      userTotpEnrolledAt: userRow?.totp_enrolled_at ?? null,
      remainingSessions: sessRow?.cnt ?? -1,
      shaCheckLen: (await sha256("x")).byteLength,
      trace: trace.entries,
    });

    expect(confirmRes.status).toBe(409);
    expect(userRow?.totp_enrolled_at).toBeNull();
    expect(sessRow?.cnt).toBe(0);
  });
});
