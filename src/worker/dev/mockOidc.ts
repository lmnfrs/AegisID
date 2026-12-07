import { Hono } from "hono";
import { cors } from "hono/cors";

// DEV-ONLY mock OIDC discovery, JWKS, token, and userinfo endpoints for local RP testing.
// Mounted only when showDev is true in src/worker/index.ts.

const ALLOWED_ORIGINS = new Set([
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5175",
  "http://localhost:5176",
  "http://localhost:5177",
]);

const mockOidcCors = cors({
  origin: (origin) => (ALLOWED_ORIGINS.has(origin) ? origin : ""),
  allowMethods: ["GET", "POST", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization"],
});

const ECDSA_P256 = { name: "ECDSA", namedCurve: "P-256" } as const;
const ECDSA_SHA256 = { name: "ECDSA", hash: "SHA-256" } as const;

const CODE_TTL_MS = 2 * 60 * 1000;
const TOKEN_TTL_SECONDS = 3600;

interface MockOidcUser {
  sub: string;
  name: string;
  email: string;
  role: string;
  tenant: string;
}

interface StoredAuthCode {
  code: string;
  tenantSlug: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
  nonce: string;
  user: MockOidcUser;
  expiresAt: number;
}

interface StoredAccessToken {
  tenantSlug: string;
  clientId: string;
  user: MockOidcUser;
  expiresAt: number;
}

interface CachedJwkPair {
  kid: string;
  privateJwk: JsonWebKey;
  publicJwk: JsonWebKey & { kid: string; use: string; alg: string };
}

const authCodes = new Map<string, StoredAuthCode>();
const accessTokens = new Map<string, StoredAccessToken>();
let cachedKeyPair: CachedJwkPair | null = null;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeJson(value: unknown): string {
  return base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)));
}

function randomBase64Url(byteLength = 24): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return base64UrlEncode(bytes);
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64UrlEncode(new Uint8Array(digest));
}

async function getSigningJwkPair(env: Env): Promise<CachedJwkPair> {
  if (cachedKeyPair) return cachedKeyPair;

  if (typeof env.JWT_PRIVATE_JWK === "string" && env.JWT_PRIVATE_JWK.length > 0) {
    try {
      const parsed = JSON.parse(env.JWT_PRIVATE_JWK) as JsonWebKey & { kid?: string };
      if (parsed.kty === "EC" && parsed.crv === "P-256" && parsed.d && parsed.x && parsed.y) {
        const kid = parsed.kid ?? "aegis-dev-es256";
        cachedKeyPair = {
          kid,
          privateJwk: parsed,
          publicJwk: {
            kty: parsed.kty,
            crv: parsed.crv,
            x: parsed.x,
            y: parsed.y,
            kid,
            use: "sig",
            alg: "ES256",
          },
        };
        return cachedKeyPair;
      }
    } catch {
      // Fall through to ephemeral dev key generation
    }
  }

  const generated = (await crypto.subtle.generateKey(ECDSA_P256, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const privateJwk = (await crypto.subtle.exportKey("jwk", generated.privateKey)) as JsonWebKey;
  const publicRaw = (await crypto.subtle.exportKey("jwk", generated.publicKey)) as JsonWebKey;
  const kid = `mock-es256-${randomBase64Url(6)}`;

  cachedKeyPair = {
    kid,
    privateJwk,
    publicJwk: {
      kty: publicRaw.kty,
      crv: publicRaw.crv,
      x: publicRaw.x,
      y: publicRaw.y,
      kid,
      use: "sig",
      alg: "ES256",
    },
  };
  return cachedKeyPair;
}

async function signEs256Jwt(env: Env, payload: Record<string, unknown>): Promise<string> {
  const pair = await getSigningJwkPair(env);
  const key = await crypto.subtle.importKey("jwk", pair.privateJwk, ECDSA_P256, false, ["sign"]);
  const header = { alg: "ES256", typ: "JWT", kid: pair.kid };
  const signingInput = `${encodeJson(header)}.${encodeJson(payload)}`;
  const signature = await crypto.subtle.sign(
    ECDSA_SHA256,
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

function purgeExpired(): void {
  const now = Date.now();
  for (const [k, v] of authCodes.entries()) {
    if (v.expiresAt <= now) authCodes.delete(k);
  }
  for (const [k, v] of accessTokens.entries()) {
    if (v.expiresAt <= now) accessTokens.delete(k);
  }
}

export const devMockOidcWellKnown = new Hono<{ Bindings: Env }>();
devMockOidcWellKnown.use("*", mockOidcCors);

devMockOidcWellKnown.get("/openid-configuration", (c) => {
  const slug = c.req.param("slug") ?? "default";
  const origin = new URL(c.req.url).origin;
  const issuer = `${origin}/t/${slug}`;

  return c.json({
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/api/v1/mock-oidc/token`,
    userinfo_endpoint: `${issuer}/api/v1/mock-oidc/userinfo`,
    end_session_endpoint: `${origin}/logout?tenant=${encodeURIComponent(slug)}`,
    jwks_uri: `${issuer}/.well-known/jwks.json`,
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["ES256"],
    scopes_supported: ["openid", "profile", "email"],
    code_challenge_methods_supported: ["S256"],
  });
});

devMockOidcWellKnown.get("/jwks.json", async (c) => {
  const pair = await getSigningJwkPair(c.env);
  return c.json({ keys: [pair.publicJwk] });
});

export const devMockOidcApi = new Hono<{ Bindings: Env }>();
devMockOidcApi.use("*", mockOidcCors);

devMockOidcApi.post("/code", async (c) => {
  purgeExpired();
  const slug = c.req.param("slug") ?? "";
  const body = (await c.req.json<Record<string, unknown>>().catch(() => null)) ?? {};

  const clientId = typeof body.clientId === "string" ? body.clientId : "";
  const redirectUri = typeof body.redirectUri === "string" ? body.redirectUri : "";
  const scope = typeof body.scope === "string" ? body.scope : "openid profile email";
  const codeChallenge = typeof body.codeChallenge === "string" ? body.codeChallenge : "";
  const codeChallengeMethod = body.codeChallengeMethod === "S256" ? "S256" : null;
  const nonce = typeof body.nonce === "string" ? body.nonce : "";
  const userObj = (body.user ?? null) as Partial<MockOidcUser> | null;

  if (!slug || !clientId || !redirectUri || !codeChallenge || !codeChallengeMethod) {
    return c.json(
      { error: "invalid_request", error_description: "Missing PKCE or client fields" },
      400,
    );
  }
  if (!userObj?.sub || !userObj.email || !userObj.tenant) {
    return c.json({ error: "invalid_request", error_description: "Missing user context" }, 400);
  }
  if (userObj.tenant !== slug) {
    return c.json({ error: "access_denied", error_description: "Tenant isolation violation" }, 403);
  }

  const code = randomBase64Url(24);
  authCodes.set(code, {
    code,
    tenantSlug: slug,
    clientId,
    redirectUri,
    scope,
    codeChallenge,
    codeChallengeMethod,
    nonce,
    user: {
      sub: userObj.sub,
      name: userObj.name ?? userObj.email,
      email: userObj.email,
      role: userObj.role ?? "USER",
      tenant: userObj.tenant,
    },
    expiresAt: Date.now() + CODE_TTL_MS,
  });

  return c.json({ code });
});

devMockOidcApi.post("/token", async (c) => {
  purgeExpired();
  const slug = c.req.param("slug") ?? "";
  const contentType = c.req.header("content-type") ?? "";

  const params: Record<string, string> = {};
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const form = new URLSearchParams(await c.req.text());
    form.forEach((value, key) => {
      params[key] = value;
    });
  } else {
    const raw = (await c.req.json<Record<string, unknown>>().catch(() => null)) ?? {};
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === "string") params[key] = value;
    }
  }

  const grantType = params.grant_type;
  const code = params.code;
  const clientId = params.client_id;
  const redirectUri = params.redirect_uri;
  const codeVerifier = params.code_verifier;

  if (grantType !== "authorization_code") {
    return c.json({ error: "unsupported_grant_type" }, 400);
  }
  if (!code || !clientId || !redirectUri || !codeVerifier) {
    return c.json(
      { error: "invalid_request", error_description: "Missing required token parameters" },
      400,
    );
  }

  // Single-use: consume immediately before checking PKCE.
  const record = authCodes.get(code);
  authCodes.delete(code);

  if (!record || record.expiresAt <= Date.now()) {
    return c.json(
      {
        error: "invalid_grant",
        error_description: "Authorization code is unknown, expired, or already used",
      },
      400,
    );
  }
  if (
    record.tenantSlug !== slug ||
    record.clientId !== clientId ||
    record.redirectUri !== redirectUri
  ) {
    return c.json(
      { error: "invalid_grant", error_description: "Client, tenant, or redirect_uri mismatch" },
      400,
    );
  }

  const computedChallenge = await sha256Base64Url(codeVerifier);
  if (computedChallenge !== record.codeChallenge) {
    return c.json(
      { error: "invalid_grant", error_description: "PKCE code_verifier does not match code_challenge" },
      400,
    );
  }

  const origin = new URL(c.req.url).origin;
  const issuer = `${origin}/t/${slug}`;
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + TOKEN_TTL_SECONDS;

  const idToken = await signEs256Jwt(c.env, {
    iss: issuer,
    sub: record.user.sub,
    aud: record.clientId,
    tenant: record.user.tenant,
    email: record.user.email,
    name: record.user.name,
    role: record.user.role,
    nonce: record.nonce,
    iat,
    exp,
  });

  const accessToken = await signEs256Jwt(c.env, {
    iss: issuer,
    sub: record.user.sub,
    aud: record.clientId,
    tenant: record.user.tenant,
    scope: record.scope,
    jti: crypto.randomUUID(),
    iat,
    exp,
  });

  accessTokens.set(accessToken, {
    tenantSlug: slug,
    clientId: record.clientId,
    user: record.user,
    expiresAt: exp * 1000,
  });

  return c.json({
    token_type: "Bearer",
    expires_in: TOKEN_TTL_SECONDS,
    scope: record.scope,
    access_token: accessToken,
    id_token: idToken,
  });
});

devMockOidcApi.get("/userinfo", (c) => {
  purgeExpired();
  const slug = c.req.param("slug") ?? "";
  const header = c.req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";

  const session = token ? accessTokens.get(token) : undefined;
  if (!session || session.expiresAt <= Date.now() || session.tenantSlug !== slug) {
    return c.json({ error: "invalid_token" }, 401);
  }

  return c.json({
    sub: session.user.sub,
    name: session.user.name,
    email: session.user.email,
    tenant: session.user.tenant,
    role: session.user.role,
  });
});