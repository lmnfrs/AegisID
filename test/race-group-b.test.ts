import { beforeAll, describe, expect, it } from "vitest";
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
  currentTotpCodes,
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

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const parts = jwt.split(".");
  const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
  const json = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return JSON.parse(json) as Record<string, unknown>;
}

describe("Group B — Reproduced TOCTOU Vulnerabilities (RC-04, RC-06, RC-09b/c, RC-10, RC-11)", () => {
  beforeAll(async () => {
    await ensureMigrated();
    installTurnstileMock();
  });

  it.fails(
    "RC-04a: Recovery request with valid TOTP still mints JWT after concurrent invalid attempts burn the recovery_token",
    async () => {
      await waitForSafeTotpWindow(4000);
      const slug = "rc04a-recover-burn";
      const tenantId = await seedTenant(slug);
      const user = await seedUser({
        tenantId,
        username: "alice",
        email: "alice@example.com",
        withTotp: true,
      });
      const { tokenId, rawToken } = await seedRecoveryToken({
        tenantId,
        userId: user.userId,
        kind: "recover",
      });
      const step = totpStep(Date.now());
      const validCode = await totpCode(user.totpSecret!, step);
      const invalidCode = validCode === "000000" ? "111111" : "000000";

      const trace = createSqlTrace();
      const realDb = getBaseEnv().DB;
      const validPausedBeforeUserUpdate = createDeferred();
      const bruteForceDone = createDeferred();

      const validDb = createBarrierDb(realDb, trace, "Valid-Req", [
        {
          tag: "Valid-Req",
          op: "run",
          sqlIncludes: "UPDATE users SET totp_last_step",
          once: true,
          before: async () => {
            validPausedBeforeUserUpdate.resolve();
            await bruteForceDone.promise;
          },
        },
      ]);

      const validPromise = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/recover`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-turnstile-response": "test-turnstile:recover",
            "cf-connecting-ip": "10.4.0.1",
          },
          body: JSON.stringify({ token: rawToken, code: validCode }),
        }),
        buildTestEnv({ DB: validDb }),
      );

      await validPausedBeforeUserUpdate.promise;

      const badStatuses: number[] = [];
      for (let i = 1; i <= 5; i++) {
        const badDb = createBarrierDb(realDb, trace, `Bad-Req-${i}`, []);
        const badRes = await dispatchWorker(
          new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/recover`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "cf-turnstile-response": "test-turnstile:recover",
              "cf-connecting-ip": `10.4.0.${i + 10}`,
            },
            body: JSON.stringify({ token: rawToken, code: invalidCode }),
          }),
          buildTestEnv({ DB: badDb }),
        );
        badStatuses.push(badRes.status);
      }

      const tokenRowBeforeRelease = await realDb
        .prepare("SELECT COUNT(*) AS cnt FROM recovery_tokens WHERE id = ?")
        .bind(tokenId)
        .first<{ cnt: number }>();

      bruteForceDone.resolve();
      const validRes = await validPromise;
      const validBody = (await validRes.json()) as { ok: boolean; token?: string };

      const userAfter = await realDb
        .prepare("SELECT totp_last_step FROM users WHERE id = ?")
        .bind(user.userId)
        .first<{ totp_last_step: number | null }>();

      recordEvidence({
        caseId: "RC-04a",
        group: "B",
        mode: "White-box Deterministic Barrier",
        badStatuses,
        tokenExistsAfterBruteForceBurn: tokenRowBeforeRelease?.cnt ?? -1,
        validReqStatus: validRes.status,
        validReqIssuedJwt: Boolean(validBody.token),
        userTotpLastStepAfter: userAfter?.totp_last_step ?? null,
        trace: trace.entries,
      });

      // Security invariant: once burned (> MAX_RECOVERY_ATTEMPTS), the recovery token must not mint a JWT
      expect(tokenRowBeforeRelease?.cnt).toBe(0);
      expect(validRes.status).toBe(400);
    },
  );

  it.fails(
    "RC-04b: Single recovery Magic Link mints 3 distinct Recovery JWTs concurrently using TOTP_WINDOW=1 (t-1, t, t+1)",
    async () => {
      await waitForSafeTotpWindow(6000);
      const slug = "rc04b-recover-triple";
      const tenantId = await seedTenant(slug);
      const user = await seedUser({
        tenantId,
        username: "alice",
        email: "alice@example.com",
        withTotp: true,
      });
      const { tokenId, rawToken } = await seedRecoveryToken({
        tenantId,
        userId: user.userId,
        kind: "recover",
      });
      const codes = await currentTotpCodes(user.totpSecret!);

      const trace = createSqlTrace();
      const realDb = getBaseEnv().DB;

      const prevReadUser = createDeferred();
      const currReadUser = createDeferred();
      const nextReadUser = createDeferred();
      const releasePrev = createDeferred();
      const releaseCurr = createDeferred();
      const releaseNext = createDeferred();

      const dbPrev = createBarrierDb(realDb, trace, "Req-t-1", [
        {
          tag: "Req-t-1",
          op: "first",
          sqlIncludes: "FROM users",
          once: true,
          after: async () => {
            prevReadUser.resolve();
            await releasePrev.promise;
          },
        },
      ]);
      const dbCurr = createBarrierDb(realDb, trace, "Req-t", [
        {
          tag: "Req-t",
          op: "first",
          sqlIncludes: "FROM users",
          once: true,
          after: async () => {
            currReadUser.resolve();
            await releaseCurr.promise;
          },
        },
      ]);
      const dbNext = createBarrierDb(realDb, trace, "Req-t+1", [
        {
          tag: "Req-t+1",
          op: "first",
          sqlIncludes: "FROM users",
          once: true,
          after: async () => {
            nextReadUser.resolve();
            await releaseNext.promise;
          },
        },
      ]);

      const pPrev = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/recover`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-turnstile-response": "test-turnstile:recover",
            "cf-connecting-ip": "10.4.1.1",
          },
          body: JSON.stringify({ token: rawToken, code: codes.prev }),
        }),
        buildTestEnv({ DB: dbPrev }),
      );
      const pCurr = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/recover`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-turnstile-response": "test-turnstile:recover",
            "cf-connecting-ip": "10.4.1.2",
          },
          body: JSON.stringify({ token: rawToken, code: codes.curr }),
        }),
        buildTestEnv({ DB: dbCurr }),
      );
      const pNext = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/recover`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-turnstile-response": "test-turnstile:recover",
            "cf-connecting-ip": "10.4.1.3",
          },
          body: JSON.stringify({ token: rawToken, code: codes.next }),
        }),
        buildTestEnv({ DB: dbNext }),
      );

      await Promise.all([prevReadUser.promise, currReadUser.promise, nextReadUser.promise]);

      releasePrev.resolve();
      const resPrev = await pPrev;
      releaseCurr.resolve();
      const resCurr = await pCurr;
      releaseNext.resolve();
      const resNext = await pNext;

      const bodies = await Promise.all([
        resPrev.json() as Promise<{ ok: boolean; token?: string }>,
        resCurr.json() as Promise<{ ok: boolean; token?: string }>,
        resNext.json() as Promise<{ ok: boolean; token?: string }>,
      ]);
      const statuses = [resPrev.status, resCurr.status, resNext.status];
      const issuedJtis = bodies
        .filter((b) => typeof b.token === "string")
        .map((b) => decodeJwtPayload(b.token!).jti);

      const userAfter = await realDb
        .prepare("SELECT totp_last_step FROM users WHERE id = ?")
        .bind(user.userId)
        .first<{ totp_last_step: number | null }>();
      const remainingTokens = await realDb
        .prepare("SELECT COUNT(*) AS cnt FROM recovery_tokens WHERE id = ?")
        .bind(tokenId)
        .first<{ cnt: number }>();

      recordEvidence({
        caseId: "RC-04b",
        group: "B",
        mode: "White-box Deterministic Barrier (TOTP_WINDOW=1)",
        stepBase: codes.step,
        statuses,
        issuedJwtCount: issuedJtis.length,
        issuedJtis,
        userTotpLastStepAfter: userAfter?.totp_last_step ?? null,
        remainingTokens: remainingTokens?.cnt ?? -1,
        trace: trace.entries,
      });

      // Security invariant: one recovery Magic Link must issue at most 1 Recovery JWT
      expect(issuedJtis.length).toBeLessThanOrEqual(1);
    },
  );

  it.fails(
    "RC-06a: Concurrent /login/verify allows credentials.counter to roll back from 12 to 11",
    async () => {
      const slug = "rc06a-login-counter-rollback";
      const tenantId = await seedTenant(slug);
      const user = await seedUser({ tenantId, username: "alice" });
      const authn = await createSoftwareAuthenticator();
      await seedCredential({ tenantId, userId: user.userId, authenticator: authn, counter: 10 });

      const opt1Res = await dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/login/options`, {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "10.6.0.10" },
          body: JSON.stringify({ username: "alice" }),
        }),
      );
      const opt2Res = await dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/login/options`, {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "10.6.0.11" },
          body: JSON.stringify({ username: "alice" }),
        }),
      );
      const opt1 = (await opt1Res.json()) as { challengeId: string; options: { challenge: string } };
      const opt2 = (await opt2Res.json()) as { challengeId: string; options: { challenge: string } };

      const assertion11 = await buildAuthenticationResponse({
        authenticator: authn,
        challenge: opt1.options.challenge,
        origin: TEST_ORIGIN,
        rpId: TEST_RP_ID,
        signCount: 11,
        userHandle: user.userHandle,
      });
      const assertion12 = await buildAuthenticationResponse({
        authenticator: authn,
        challenge: opt2.options.challenge,
        origin: TEST_ORIGIN,
        rpId: TEST_RP_ID,
        signCount: 12,
        userHandle: user.userHandle,
      });

      const trace = createSqlTrace();
      const realDb = getBaseEnv().DB;
      const req11AtUpdate = createDeferred();
      const req12AtUpdate = createDeferred();
      const release11 = createDeferred();
      const release12 = createDeferred();

      const db11 = createBarrierDb(realDb, trace, "Req-cnt11", [
        {
          tag: "Req-cnt11",
          op: "run",
          sqlIncludes: "UPDATE credentials SET counter",
          once: true,
          before: async () => {
            req11AtUpdate.resolve();
            await release11.promise;
          },
        },
      ]);
      const db12 = createBarrierDb(realDb, trace, "Req-cnt12", [
        {
          tag: "Req-cnt12",
          op: "run",
          sqlIncludes: "UPDATE credentials SET counter",
          once: true,
          before: async () => {
            req12AtUpdate.resolve();
            await release12.promise;
          },
        },
      ]);

      const p11 = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/login/verify`, {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "10.6.0.1" },
          body: JSON.stringify({ challengeId: opt1.challengeId, response: assertion11 }),
        }),
        buildTestEnv({ DB: db11 }),
      );
      const p12 = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/login/verify`, {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "10.6.0.2" },
          body: JSON.stringify({ challengeId: opt2.challengeId, response: assertion12 }),
        }),
        buildTestEnv({ DB: db12 }),
      );

      await Promise.all([req11AtUpdate.promise, req12AtUpdate.promise]);

      // Write counter=12 first
      release12.resolve();
      const res12 = await p12;
      const midRow = await realDb
        .prepare("SELECT counter FROM credentials WHERE tenant_id = ? AND id = ?")
        .bind(tenantId, authn.id)
        .first<{ counter: number }>();

      // Then write counter=11 second
      release11.resolve();
      const res11 = await p11;
      const finalRow = await realDb
        .prepare("SELECT counter FROM credentials WHERE tenant_id = ? AND id = ?")
        .bind(tenantId, authn.id)
        .first<{ counter: number }>();

      recordEvidence({
        caseId: "RC-06a",
        group: "B",
        mode: "White-box Deterministic Barrier",
        initialCounter: 10,
        status12: res12.status,
        counterAfter12: midRow?.counter ?? -1,
        status11: res11.status,
        finalCounterAfter11: finalRow?.counter ?? -1,
        trace: trace.entries,
      });

      // Security invariant: counter must remain monotonic (12)
      expect(finalRow?.counter).toBe(12);
    },
  );

  it.fails(
    "RC-06b: Concurrent /dash/stepup/verify allows credentials.counter to roll back from 12 to 11",
    async () => {
      const slug = "rc06b-stepup-counter-rollback";
      const tenantId = await seedTenant(slug);
      const user = await seedUser({ tenantId, username: "alice" });
      const authn = await createSoftwareAuthenticator();
      await seedCredential({ tenantId, userId: user.userId, authenticator: authn, counter: 10 });
      const session = await seedSession({ tenantId, userId: user.userId, credentialId: authn.id });

      const opt1Res = await dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/stepup/options`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: session.cookieHeader,
            "cf-connecting-ip": "10.6.1.10",
          },
          body: JSON.stringify({}),
        }),
      );
      const opt2Res = await dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/stepup/options`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: session.cookieHeader,
            "cf-connecting-ip": "10.6.1.11",
          },
          body: JSON.stringify({}),
        }),
      );
      const opt1 = (await opt1Res.json()) as { challengeId: string; options: { challenge: string } };
      const opt2 = (await opt2Res.json()) as { challengeId: string; options: { challenge: string } };

      const assertion11 = await buildAuthenticationResponse({
        authenticator: authn,
        challenge: opt1.options.challenge,
        origin: TEST_ORIGIN,
        rpId: TEST_RP_ID,
        signCount: 11,
        userHandle: user.userHandle,
      });
      const assertion12 = await buildAuthenticationResponse({
        authenticator: authn,
        challenge: opt2.options.challenge,
        origin: TEST_ORIGIN,
        rpId: TEST_RP_ID,
        signCount: 12,
        userHandle: user.userHandle,
      });

      const trace = createSqlTrace();
      const realDb = getBaseEnv().DB;
      const req11AtBatch = createDeferred();
      const req12AtBatch = createDeferred();
      const release11 = createDeferred();
      const release12 = createDeferred();

      const db11 = createBarrierDb(realDb, trace, "Stepup-cnt11", [
        {
          tag: "Stepup-cnt11",
          op: "batch",
          sqlIncludes: "UPDATE credentials SET counter",
          once: true,
          before: async () => {
            req11AtBatch.resolve();
            await release11.promise;
          },
        },
      ]);
      const db12 = createBarrierDb(realDb, trace, "Stepup-cnt12", [
        {
          tag: "Stepup-cnt12",
          op: "batch",
          sqlIncludes: "UPDATE credentials SET counter",
          once: true,
          before: async () => {
            req12AtBatch.resolve();
            await release12.promise;
          },
        },
      ]);

      const p11 = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/stepup/verify`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: session.cookieHeader,
            "cf-connecting-ip": "10.6.1.1",
          },
          body: JSON.stringify({ challengeId: opt1.challengeId, response: assertion11 }),
        }),
        buildTestEnv({ DB: db11 }),
      );
      const p12 = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/stepup/verify`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: session.cookieHeader,
            "cf-connecting-ip": "10.6.1.2",
          },
          body: JSON.stringify({ challengeId: opt2.challengeId, response: assertion12 }),
        }),
        buildTestEnv({ DB: db12 }),
      );

      await Promise.all([req11AtBatch.promise, req12AtBatch.promise]);

      release12.resolve();
      const res12 = await p12;
      const midRow = await realDb
        .prepare("SELECT counter FROM credentials WHERE tenant_id = ? AND id = ?")
        .bind(tenantId, authn.id)
        .first<{ counter: number }>();

      release11.resolve();
      const res11 = await p11;
      const finalRow = await realDb
        .prepare("SELECT counter FROM credentials WHERE tenant_id = ? AND id = ?")
        .bind(tenantId, authn.id)
        .first<{ counter: number }>();

      recordEvidence({
        caseId: "RC-06b",
        group: "B",
        mode: "White-box Deterministic Barrier",
        initialCounter: 10,
        status12: res12.status,
        counterAfter12: midRow?.counter ?? -1,
        status11: res11.status,
        finalCounterAfter11: finalRow?.counter ?? -1,
        trace: trace.entries,
      });

      expect(finalRow?.counter).toBe(12);
    },
  );

  it.fails(
    "RC-09b: /dash/passkeys/register/verify still inserts new passkey after concurrent /login/logout",
    async () => {
      const slug = "rc09b-passkey-add-vs-logout";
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

      const optRes = await dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/register/options`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: session.cookieHeader,
            "cf-connecting-ip": "10.9.1.10",
          },
          body: JSON.stringify({}),
        }),
      );
      expect(optRes.status).toBe(200);
      const opt = (await optRes.json()) as { challengeId: string; options: { challenge: string } };

      const newAuthn = await createSoftwareAuthenticator();
      const reg = await buildRegistrationResponse({
        authenticator: newAuthn,
        challenge: opt.options.challenge,
        origin: TEST_ORIGIN,
        rpId: TEST_RP_ID,
      });

      const trace = createSqlTrace();
      const realDb = getBaseEnv().DB;
      const regReady = createDeferred();
      const logoutDone = createDeferred();

      const regDb = createBarrierDb(realDb, trace, "Passkey-Add", [
        {
          tag: "Passkey-Add",
          op: "run",
          sqlIncludes: "INSERT INTO credentials",
          once: true,
          before: async () => {
            regReady.resolve();
            await logoutDone.promise;
          },
        },
      ]);
      const logoutDb = createBarrierDb(realDb, trace, "Logout", []);

      const regPromise = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/register/verify`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: session.cookieHeader,
            "cf-connecting-ip": "10.9.1.1",
          },
          body: JSON.stringify({ challengeId: opt.challengeId, nickname: "Sneaky Key", response: reg }),
        }),
        buildTestEnv({ DB: regDb }),
      );

      await regReady.promise;

      const logoutRes = await dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/login/logout`, {
          method: "POST",
          headers: { cookie: session.cookieHeader, "cf-connecting-ip": "10.9.1.2" },
        }),
        buildTestEnv({ DB: logoutDb }),
      );
      expect(logoutRes.status).toBe(200);
      logoutDone.resolve();

      const regRes = await regPromise;
      const newCredRow = await realDb
        .prepare("SELECT COUNT(*) AS cnt FROM credentials WHERE tenant_id = ? AND id = ?")
        .bind(tenantId, newAuthn.id)
        .first<{ cnt: number }>();
      const sessRow = await realDb
        .prepare("SELECT COUNT(*) AS cnt FROM sessions WHERE tenant_id = ?")
        .bind(tenantId)
        .first<{ cnt: number }>();

      recordEvidence({
        caseId: "RC-09b",
        group: "B",
        mode: "White-box Deterministic Barrier",
        logoutStatus: logoutRes.status,
        registerVerifyStatus: regRes.status,
        remainingSessions: sessRow?.cnt ?? -1,
        insertedCredentialAfterLogout: newCredRow?.cnt ?? -1,
        trace: trace.entries,
      });

      // Security invariant: logged-out session must not register a new passkey
      expect(regRes.status).not.toBe(200);
    },
  );

  it.fails(
    "RC-09c: DELETE /dash/passkeys/:id still revokes passkey after concurrent /login/logout",
    async () => {
      const slug = "rc09c-passkey-del-vs-logout";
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

      const trace = createSqlTrace();
      const realDb = getBaseEnv().DB;
      const delReady = createDeferred();
      const logoutDone = createDeferred();

      const delDb = createBarrierDb(realDb, trace, "Passkey-Delete", [
        {
          tag: "Passkey-Delete",
          op: "run",
          sqlIncludes: "DELETE FROM credentials",
          once: true,
          before: async () => {
            delReady.resolve();
            await logoutDone.promise;
          },
        },
      ]);
      const logoutDb = createBarrierDb(realDb, trace, "Logout", []);

      const delPromise = dispatchWorker(
        new Request(
          `${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/${encodeURIComponent(authB.id)}`,
          {
            method: "DELETE",
            headers: {
              "content-type": "application/json",
              cookie: session.cookieHeader,
              "cf-connecting-ip": "10.9.2.1",
            },
          },
        ),
        buildTestEnv({ DB: delDb }),
      );

      await delReady.promise;

      const logoutRes = await dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/login/logout`, {
          method: "POST",
          headers: { cookie: session.cookieHeader, "cf-connecting-ip": "10.9.2.2" },
        }),
        buildTestEnv({ DB: logoutDb }),
      );
      expect(logoutRes.status).toBe(200);
      logoutDone.resolve();

      const delRes = await delPromise;
      const credCount = await realDb
        .prepare("SELECT COUNT(*) AS cnt FROM credentials WHERE tenant_id = ? AND user_id = ?")
        .bind(tenantId, user.userId)
        .first<{ cnt: number }>();

      recordEvidence({
        caseId: "RC-09c",
        group: "B",
        mode: "White-box Deterministic Barrier",
        logoutStatus: logoutRes.status,
        deletePasskeyStatus: delRes.status,
        remainingCredentialsAfterDelete: credCount?.cnt ?? -1,
        trace: trace.entries,
      });

      // Security invariant: logged-out session must not revoke a passkey
      expect(delRes.status).not.toBe(200);
    },
  );

  it.fails(
    "RC-10: GET /oidc/authorize still issues auth_code after concurrent /login/logout while dropping activity_events log",
    async () => {
      const slug = "rc10-oidc-authorize-vs-logout";
      const tenantId = await seedTenant(slug);
      const user = await seedUser({ tenantId, username: "alice" });
      const client = await seedOidcClient({
        tenantId,
        clientId: "app-rc10",
        redirectUri: "https://rp.example.com/cb",
      });
      const session = await seedSession({ tenantId, userId: user.userId });
      const pkce = await createPkcePair();

      const authUrl = new URL(`${TEST_ORIGIN}/t/${slug}/api/v1/oidc/authorize`);
      authUrl.searchParams.set("client_id", client.clientId);
      authUrl.searchParams.set("redirect_uri", client.redirectUri);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("scope", "1");
      authUrl.searchParams.set("state", "st-rc10");
      authUrl.searchParams.set("code_challenge", pkce.challenge);
      authUrl.searchParams.set("code_challenge_method", "S256");

      const trace = createSqlTrace();
      const realDb = getBaseEnv().DB;
      const authReady = createDeferred();
      const logoutDone = createDeferred();

      const authDb = createBarrierDb(realDb, trace, "OIDC-Authorize", [
        {
          tag: "OIDC-Authorize",
          op: "batch",
          sqlIncludes: "INSERT INTO auth_codes",
          once: true,
          before: async () => {
            authReady.resolve();
            await logoutDone.promise;
          },
        },
      ]);
      const logoutDb = createBarrierDb(realDb, trace, "Logout", []);

      const authPromise = dispatchWorker(
        new Request(authUrl.toString(), {
          method: "GET",
          headers: { cookie: session.cookieHeader, "cf-connecting-ip": "10.10.0.1" },
        }),
        buildTestEnv({ DB: authDb }),
      );

      await authReady.promise;

      const logoutRes = await dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/login/logout`, {
          method: "POST",
          headers: { cookie: session.cookieHeader, "cf-connecting-ip": "10.10.0.2" },
        }),
        buildTestEnv({ DB: logoutDb }),
      );
      expect(logoutRes.status).toBe(200);
      logoutDone.resolve();

      const authRes = await authPromise;
      const location = authRes.headers.get("location");
      const issuedCode = location ? new URL(location).searchParams.get("code") : null;

      const authCodesCount = await realDb
        .prepare("SELECT COUNT(*) AS cnt FROM auth_codes WHERE tenant_id = ?")
        .bind(tenantId)
        .first<{ cnt: number }>();
      const oidcAuditCount = await realDb
        .prepare(
          "SELECT COUNT(*) AS cnt FROM activity_events WHERE tenant_id = ? AND kind = 'oidc_authorized'",
        )
        .bind(tenantId)
        .first<{ cnt: number }>();

      recordEvidence({
        caseId: "RC-10",
        group: "B",
        mode: "White-box Deterministic Barrier",
        logoutStatus: logoutRes.status,
        authorizeStatus: authRes.status,
        issuedCodePresent: Boolean(issuedCode),
        authCodesCount: authCodesCount?.cnt ?? -1,
        oidcAuthorizedAuditEventsCount: oidcAuditCount?.cnt ?? -1,
        trace: trace.entries,
      });

      // Security invariant: logged-out session must not create an auth_code (especially without audit trail)
      expect(authCodesCount?.cnt).toBe(0);
    },
  );

  it.fails(
    "RC-11a: /login/verify still creates a new session using a passkey revoked concurrently by DELETE /dash/passkeys/:id",
    async () => {
      const slug = "rc11a-login-vs-revoke";
      const tenantId = await seedTenant(slug);
      const user = await seedUser({ tenantId, username: "alice" });
      const credKeep = await createSoftwareAuthenticator();
      const credRevoke = await createSoftwareAuthenticator();
      await seedCredential({ tenantId, userId: user.userId, authenticator: credKeep, counter: 1 });
      await seedCredential({
        tenantId,
        userId: user.userId,
        authenticator: credRevoke,
        counter: 10,
      });

      const adminSession = await seedSession({
        tenantId,
        userId: user.userId,
        credentialId: credKeep.id,
        stepupTtlMs: 300_000,
      });

      const optRes = await dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/login/options`, {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "10.11.0.10" },
          body: JSON.stringify({ username: "alice" }),
        }),
      );
      expect(optRes.status).toBe(200);
      const opt = (await optRes.json()) as { challengeId: string; options: { challenge: string } };

      const assertion = await buildAuthenticationResponse({
        authenticator: credRevoke,
        challenge: opt.options.challenge,
        origin: TEST_ORIGIN,
        rpId: TEST_RP_ID,
        signCount: 11,
        userHandle: user.userHandle,
      });

      const trace = createSqlTrace();
      const realDb = getBaseEnv().DB;
      const loginReady = createDeferred();
      const revokeDone = createDeferred();

      const loginDb = createBarrierDb(realDb, trace, "Login-Verify", [
        {
          tag: "Login-Verify",
          op: "run",
          sqlIncludes: "UPDATE credentials SET counter",
          once: true,
          before: async () => {
            loginReady.resolve();
            await revokeDone.promise;
          },
        },
      ]);
      const revokeDb = createBarrierDb(realDb, trace, "Revoke-Passkey", []);

      const loginPromise = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/login/verify`, {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "10.11.0.1" },
          body: JSON.stringify({ challengeId: opt.challengeId, response: assertion }),
        }),
        buildTestEnv({ DB: loginDb }),
      );

      await loginReady.promise;

      const revokeRes = await dispatchWorker(
        new Request(
          `${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/${encodeURIComponent(credRevoke.id)}`,
          {
            method: "DELETE",
            headers: {
              "content-type": "application/json",
              cookie: adminSession.cookieHeader,
              "cf-connecting-ip": "10.11.0.2",
            },
          },
        ),
        buildTestEnv({ DB: revokeDb }),
      );
      expect(revokeRes.status).toBe(200);
      revokeDone.resolve();

      const loginRes = await loginPromise;
      const newSessions = await realDb
        .prepare(
          "SELECT COUNT(*) AS cnt FROM sessions WHERE tenant_id = ? AND credential_id = ?",
        )
        .bind(tenantId, credRevoke.id)
        .first<{ cnt: number }>();

      recordEvidence({
        caseId: "RC-11a",
        group: "B",
        mode: "White-box Deterministic Barrier",
        revokeStatus: revokeRes.status,
        loginVerifyStatus: loginRes.status,
        sessionsCreatedForRevokedCredential: newSessions?.cnt ?? -1,
        trace: trace.entries,
      });

      // Security invariant: a revoked passkey must not issue a new session
      expect(loginRes.status).not.toBe(200);
    },
  );

  it.fails(
    "RC-11b: /dash/stepup/verify still opens stepup_until using a passkey revoked concurrently by DELETE /dash/passkeys/:id",
    async () => {
      const slug = "rc11b-stepup-vs-revoke";
      const tenantId = await seedTenant(slug);
      const user = await seedUser({ tenantId, username: "alice" });
      const credKeep = await createSoftwareAuthenticator();
      const credRevoke = await createSoftwareAuthenticator();
      await seedCredential({ tenantId, userId: user.userId, authenticator: credKeep, counter: 1 });
      await seedCredential({
        tenantId,
        userId: user.userId,
        authenticator: credRevoke,
        counter: 10,
      });

      // Session A performs step-up using credRevoke (no step-up initially)
      const sessionA = await seedSession({
        tenantId,
        userId: user.userId,
        credentialId: credKeep.id,
      });
      // Session B revokes credRevoke (already stepped up)
      const sessionB = await seedSession({
        tenantId,
        userId: user.userId,
        credentialId: credKeep.id,
        stepupTtlMs: 300_000,
      });

      const optRes = await dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/stepup/options`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sessionA.cookieHeader,
            "cf-connecting-ip": "10.11.1.10",
          },
          body: JSON.stringify({}),
        }),
      );
      expect(optRes.status).toBe(200);
      const opt = (await optRes.json()) as { challengeId: string; options: { challenge: string } };

      const assertion = await buildAuthenticationResponse({
        authenticator: credRevoke,
        challenge: opt.options.challenge,
        origin: TEST_ORIGIN,
        rpId: TEST_RP_ID,
        signCount: 11,
        userHandle: user.userHandle,
      });

      const trace = createSqlTrace();
      const realDb = getBaseEnv().DB;
      const stepupReady = createDeferred();
      const revokeDone = createDeferred();

      const stepupDb = createBarrierDb(realDb, trace, "Stepup-Verify", [
        {
          tag: "Stepup-Verify",
          op: "batch",
          sqlIncludes: "UPDATE credentials SET counter",
          once: true,
          before: async () => {
            stepupReady.resolve();
            await revokeDone.promise;
          },
        },
      ]);
      const revokeDb = createBarrierDb(realDb, trace, "Revoke-Passkey", []);

      const stepupPromise = dispatchWorker(
        new Request(`${TEST_ORIGIN}/t/${slug}/api/v1/dash/stepup/verify`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: sessionA.cookieHeader,
            "cf-connecting-ip": "10.11.1.1",
          },
          body: JSON.stringify({ challengeId: opt.challengeId, response: assertion }),
        }),
        buildTestEnv({ DB: stepupDb }),
      );

      await stepupReady.promise;

      const revokeRes = await dispatchWorker(
        new Request(
          `${TEST_ORIGIN}/t/${slug}/api/v1/dash/passkeys/${encodeURIComponent(credRevoke.id)}`,
          {
            method: "DELETE",
            headers: {
              "content-type": "application/json",
              cookie: sessionB.cookieHeader,
              "cf-connecting-ip": "10.11.1.2",
            },
          },
        ),
        buildTestEnv({ DB: revokeDb }),
      );
      expect(revokeRes.status).toBe(200);
      revokeDone.resolve();

      const stepupRes = await stepupPromise;
      const sessionARow = await realDb
        .prepare("SELECT stepup_until FROM sessions WHERE id_hash = ?")
        .bind(sessionA.idHash)
        .first<{ stepup_until: number | null }>();

      recordEvidence({
        caseId: "RC-11b",
        group: "B",
        mode: "White-box Deterministic Barrier",
        revokeStatus: revokeRes.status,
        stepupVerifyStatus: stepupRes.status,
        sessionAStepupUntil: sessionARow?.stepup_until ?? null,
        trace: trace.entries,
      });

      // Security invariant: a revoked passkey must not open stepup_until
      expect(stepupRes.status).not.toBe(200);
    },
  );
});
