import {
  applyD1Migrations,
  createExecutionContext,
  waitOnExecutionContext,
  type D1Migration,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import app from "../../src/worker/index";
import { encryptSecret, randomToken, sha256 } from "../../src/worker/lib/crypto";
import { generateTotpSecret, totpCode, totpStep } from "../../src/worker/lib/totp";
import { secretAad } from "../../src/worker/recover/shared";
import type { SoftwareAuthenticator } from "./webauthn";

export const TEST_ORIGIN = "https://aegis.lmnfrs.org";
export const TEST_RP_ID = "aegis.lmnfrs.org";
export const SESSION_COOKIE_NAME = "__Secure-aegis_session";

type TestEnv = Env & {
  TEST_MIGRATIONS?: D1Migration[];
};

let migrated = false;
let turnstileMocked = false;

export function getBaseEnv(): Env {
  return env as Env;
}

export async function ensureMigrated(): Promise<void> {
  const testEnv = env as TestEnv;
  if (!migrated && testEnv.TEST_MIGRATIONS) {
    await applyD1Migrations(testEnv.DB, testEnv.TEST_MIGRATIONS);
    migrated = true;
  }
}

export function installTurnstileMock(): void {
  if (turnstileMocked) return;
  const origFetch = globalThis.fetch.bind(globalThis);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    if (url.startsWith("https://challenges.cloudflare.com/turnstile/v0/siteverify")) {
      let rawBody = "";
      if (init?.body instanceof URLSearchParams) {
        rawBody = init.body.toString();
      } else if (typeof init?.body === "string") {
        rawBody = init.body;
      } else if (input instanceof Request) {
        rawBody = await input.clone().text();
      }
      const params = new URLSearchParams(rawBody);
      const token = params.get("response") ?? "";
      const action = token.startsWith("test-turnstile:")
        ? token.slice("test-turnstile:".length)
        : "unknown";
      return Response.json({
        success: true,
        action,
        hostname: TEST_RP_ID,
      });
    }
    return origFetch(input, init);
  });
  turnstileMocked = true;
}

export function buildTestEnv(overrides?: Partial<Env>): Env {
  const base = getBaseEnv();
  return {
    ...base,
    EMAIL: {
      send: async () => ({ messageId: "test-msg-id" }),
    } as unknown as SendEmail,
    ...overrides,
  };
}

export async function dispatchWorker(
  request: Request,
  customEnv?: Env,
): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await app.fetch(request, customEnv ?? buildTestEnv(), ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

export async function seedTenant(
  slug: string,
  name = `Tenant ${slug}`,
): Promise<string> {
  const db = getBaseEnv().DB;
  const id = crypto.randomUUID();
  await db
    .prepare("INSERT INTO tenants (id, slug, name, created_at, status) VALUES (?, ?, ?, ?, 'active')")
    .bind(id, slug, name, Date.now())
    .run();
  return id;
}

export async function seedUser(input: {
  tenantId: string;
  username: string;
  role?: "user" | "admin";
  email?: string | null;
  withTotp?: boolean;
}): Promise<{
  userId: string;
  username: string;
  userHandle: Uint8Array<ArrayBuffer>;
  totpSecret: Uint8Array<ArrayBuffer> | null;
  totpSecretEnc: Uint8Array<ArrayBuffer> | null;
}> {
  const db = getBaseEnv().DB;
  const testEnv = getBaseEnv();
  const userId = crypto.randomUUID();
  const userHandle = crypto.getRandomValues(new Uint8Array(32));
  const now = Date.now();
  const role = input.role ?? "user";
  const email = input.email ?? null;
  const emailVerifiedAt = email ? now : null;

  let totpSecret: Uint8Array<ArrayBuffer> | null = null;
  let totpSecretEnc: Uint8Array<ArrayBuffer> | null = null;
  let totpEnrolledAt: number | null = null;

  if (input.withTotp) {
    totpSecret = generateTotpSecret();
    totpSecretEnc = await encryptSecret(testEnv, totpSecret, secretAad(input.tenantId, userId));
    totpEnrolledAt = now;
  }

  await db
    .prepare(
      "INSERT INTO users (id, tenant_id, username, user_handle, created_at, email, email_verified_at, totp_secret_enc, totp_enrolled_at, role, status) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')",
    )
    .bind(
      userId,
      input.tenantId,
      input.username,
      userHandle,
      now,
      email,
      emailVerifiedAt,
      totpSecretEnc,
      totpEnrolledAt,
      role,
    )
    .run();

  return {
    userId,
    username: input.username,
    userHandle,
    totpSecret,
    totpSecretEnc,
  };
}

export async function seedCredential(input: {
  tenantId: string;
  userId: string;
  authenticator: SoftwareAuthenticator;
  counter?: number;
  nickname?: string;
}): Promise<string> {
  const db = getBaseEnv().DB;
  const now = Date.now();
  await db
    .prepare(
      "INSERT INTO credentials (id, tenant_id, user_id, public_key, counter, transports, created_at, nickname) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      input.authenticator.id,
      input.tenantId,
      input.userId,
      input.authenticator.cosePublicKey,
      input.counter ?? 0,
      JSON.stringify(["internal"]),
      now,
      input.nickname ?? "Test Passkey",
    )
    .run();
  return input.authenticator.id;
}

export async function seedSession(input: {
  tenantId: string;
  userId: string;
  credentialId?: string | null;
  stepupTtlMs?: number | null;
}): Promise<{ sessionToken: string; idHash: Uint8Array<ArrayBuffer>; cookieHeader: string }> {
  const db = getBaseEnv().DB;
  const sessionToken = randomToken();
  const idHash = await sha256(sessionToken);
  const now = Date.now();
  const expiresAt = now + 8 * 60 * 60 * 1000;
  const stepupUntil = input.stepupTtlMs ? now + input.stepupTtlMs : null;

  await db
    .prepare(
      "INSERT INTO sessions (id_hash, tenant_id, user_id, created_at, expires_at, credential_id, authenticator_attachment, stepup_until) " +
        "VALUES (?, ?, ?, ?, ?, ?, 'platform', ?)",
    )
    .bind(
      idHash,
      input.tenantId,
      input.userId,
      now,
      expiresAt,
      input.credentialId ?? null,
      stepupUntil,
    )
    .run();

  return {
    sessionToken,
    idHash,
    cookieHeader: `${SESSION_COOKIE_NAME}=${sessionToken}`,
  };
}

export async function seedOidcClient(input: {
  tenantId: string;
  clientId: string;
  redirectUri: string;
  name?: string;
}): Promise<{ clientId: string; clientUuid: string; redirectUri: string }> {
  const db = getBaseEnv().DB;
  const clientUuid = crypto.randomUUID();
  const now = Date.now();
  await db.batch([
    db
      .prepare(
        "INSERT INTO oidc_clients (tenant_id, client_id, name, redirect_uri, created_at, client_uuid) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        input.tenantId,
        input.clientId,
        input.name ?? input.clientId,
        input.redirectUri,
        now,
        clientUuid,
      ),
    db
      .prepare(
        "INSERT INTO oidc_client_scopes (tenant_id, client_uuid, scope_id, scope_slot, enabled) " +
          "VALUES (?, ?, 0, 0, 1), (?, ?, 1, 1, 1), (?, ?, 2, 2, 1)",
      )
      .bind(input.tenantId, clientUuid, input.tenantId, clientUuid, input.tenantId, clientUuid),
  ]);
  return { clientId: input.clientId, clientUuid, redirectUri: input.redirectUri };
}

export async function seedRecoveryToken(input: {
  tenantId: string;
  userId: string;
  kind: "recover" | "verify_email";
  email?: string | null;
}): Promise<{ tokenId: string; rawToken: string }> {
  const db = getBaseEnv().DB;
  const tokenId = crypto.randomUUID();
  const rawToken = randomToken();
  const tokenHash = await sha256(rawToken);
  await db
    .prepare(
      "INSERT INTO recovery_tokens (id, tenant_id, user_id, token_hash, kind, email, attempts, expires_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
    )
    .bind(
      tokenId,
      input.tenantId,
      input.userId,
      tokenHash,
      input.kind,
      input.email ?? null,
      Date.now() + 15 * 60 * 1000,
    )
    .run();
  return { tokenId, rawToken };
}

export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = `${randomToken()}${randomToken().slice(0, 16)}`;
  const hashBytes = await sha256(verifier);
  let binary = "";
  for (const b of hashBytes) binary += String.fromCharCode(b);
  const challenge = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { verifier, challenge };
}

export async function currentTotpCodes(secret: Uint8Array<ArrayBuffer>): Promise<{
  prev: string;
  curr: string;
  next: string;
  step: number;
}> {
  const step = totpStep(Date.now());
  const [prev, curr, next] = await Promise.all([
    totpCode(secret, step - 1),
    totpCode(secret, step),
    totpCode(secret, step + 1),
  ]);
  return { prev, curr, next, step };
}

export async function waitForSafeTotpWindow(minRemainingMs = 4000): Promise<void> {
  const stepMs = 30_000;
  const elapsed = Date.now() % stepMs;
  const remaining = stepMs - elapsed;
  if (remaining < minRemainingMs) {
    await new Promise((resolve) => setTimeout(resolve, remaining + 150));
  }
}
