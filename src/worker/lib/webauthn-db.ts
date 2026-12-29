import type {
    AuthenticatorTransport,
    WebAuthnCredential,
} from "@simplewebauthn/server";

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export type ChallengeKind = "register" | "login";

export type StoredChallenge = {
  challenge: string;
  userId: string | null;
};

export type StoredCredential = {
  userId: string;
  username: string;
  userHandle: Uint8Array<ArrayBuffer>;
  active: boolean;
  credential: WebAuthnCredential;
};

// D1 returns BLOBs as ArrayBuffer or number[] depending on the runtime.
export function toBytes(value: unknown): Uint8Array<ArrayBuffer> {
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(
      value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer,
    );
  }
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  throw new Error("Unexpected BLOB value from D1");
}

export function parseTransports(value: string | null): AuthenticatorTransport[] | undefined {
  if (!value) return undefined;
  const parsed: unknown = JSON.parse(value);
  return Array.isArray(parsed) ? (parsed as AuthenticatorTransport[]) : undefined;
}

export async function findTenantId(db: D1Database, slug: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT id FROM tenants WHERE slug = ?")
    .bind(slug)
    .first<{ id: string }>();
  return row?.id ?? null;
}

export async function credentialsOf(
  db: D1Database,
  tenantId: string,
  userId: string,
): Promise<{ id: string; transports: AuthenticatorTransport[] | undefined }[]> {
  const { results } = await db
    .prepare("SELECT id, transports FROM credentials WHERE tenant_id = ? AND user_id = ?")
    .bind(tenantId, userId)
    .all<{ id: string; transports: string | null }>();
  return results.map((r) => ({ id: r.id, transports: parseTransports(r.transports) }));
}

export async function saveChallenge(
  db: D1Database,
  tenantId: string,
  challenge: string,
  kind: ChallengeKind,
  userId?: string,
): Promise<string> {
  const now = Date.now();
  const challengeId = crypto.randomUUID();
  await db.batch([
    db.prepare("DELETE FROM webauthn_challenges WHERE expires_at <= ?").bind(now),
    db
      .prepare(
        "INSERT INTO webauthn_challenges (id, tenant_id, challenge, kind, user_id, expires_at) " +
          "VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(challengeId, tenantId, challenge, kind, userId ?? null, now + CHALLENGE_TTL_MS),
  ]);
  return challengeId;
}

// Single use: deleted atomically before verification whether or not it is valid.
export async function takeChallenge(
  db: D1Database,
  id: unknown,
  tenantId: string,
  kind: ChallengeKind,
): Promise<StoredChallenge | null> {
  if (typeof id !== "string") return null;
  const row = await db
    .prepare(
      "DELETE FROM webauthn_challenges WHERE id = ? " +
        "RETURNING tenant_id, challenge, kind, user_id, expires_at",
    )
    .bind(id)
    .first<{
      tenant_id: string;
      challenge: string;
      kind: string;
      user_id: string | null;
      expires_at: number;
    }>();
  if (!row) return null;
  if (row.expires_at <= Date.now() || row.tenant_id !== tenantId || row.kind !== kind) return null;
  return { challenge: row.challenge, userId: row.user_id };
}

export async function findCredential(
  db: D1Database,
  tenantId: string,
  id: string,
): Promise<StoredCredential | null> {
  const row = await db
    .prepare(
      "SELECT c.id, c.user_id, c.public_key, c.counter, c.transports, u.username, u.user_handle, u.status " +
        "FROM credentials c JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.user_id " +
        "WHERE c.tenant_id = ? AND c.id = ?",
    )
    .bind(tenantId, id)
    .first<{
      id: string;
      user_id: string;
      public_key: unknown;
      counter: number;
      transports: string | null;
      username: string;
      user_handle: unknown;
      status: string;
    }>();
  if (!row) return null;
  return {
    userId: row.user_id,
    username: row.username,
    userHandle: toBytes(row.user_handle),
    active: row.status === "active",
    credential: {
      id: row.id,
      publicKey: toBytes(row.public_key),
      counter: row.counter,
      transports: parseTransports(row.transports),
    },
  };
}

export function validSlug(slug: string): boolean {
  return /^[a-z0-9-]{1,63}$/.test(slug);
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  return isObject(body) ? body : {};
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
