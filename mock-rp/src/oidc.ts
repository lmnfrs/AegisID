import type { ServiceProfile } from './serviceProfiles';

export interface IdTokenClaims {
  iss: string;
  sub: string;
  aud: string;
  tenant: string;
  email: string;
  name: string;
  role: string;
  nonce: string;
  iat: number;
  exp: number;
}

export interface VerificationChecks {
  pkceS256: boolean;
  stateMatched: boolean;
  jwksSignatureValid: boolean;
  issuerAndAudienceValid: boolean;
  nonceMatched: boolean;
  tenantMatched: boolean;
  signingAlg: string;
  kid: string;
}

export interface RpSession {
  idToken: string;
  accessToken: string;
  lastCode: string;
  claims: IdTokenClaims;
  userinfo: Record<string, unknown>;
  checks: VerificationChecks;
  authenticatedAt: number;
}

interface PendingAuthState {
  codeVerifier: string;
  state: string;
  nonce: string;
}

const ECDSA_P256 = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const ECDSA_SHA256 = { name: 'ECDSA', hash: 'SHA-256' } as const;

// Prevent React StrictMode double-invoke from consuming single-use auth code twice.
const inFlightCallbacks = new Map<string, Promise<RpSession>>();

function pendingKey(clientId: string): string {
  return `oidc_pending_${clientId}`;
}

function sessionKey(clientId: string): string {
  return `rp_session_${clientId}`;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtSegment<T>(segment: string): T {
  const json = new TextDecoder().decode(base64UrlDecode(segment));
  return JSON.parse(json) as T;
}

function randomBase64Url(byteLength = 32): string {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(byteLength)));
}

async function computePkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

export async function buildAuthorizeRedirectUrl(
  idpBaseUrl: string,
  profile: ServiceProfile,
  options?: { overrideRedirectUri?: string; promptConsent?: boolean },
): Promise<string> {
  const codeVerifier = randomBase64Url(32);
  const codeChallenge = await computePkceChallenge(codeVerifier);
  const state = randomBase64Url(16);
  const nonce = randomBase64Url(16);

  const pending: PendingAuthState = { codeVerifier, state, nonce };
  sessionStorage.setItem(pendingKey(profile.clientId), JSON.stringify(pending));

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: profile.clientId,
    redirect_uri: options?.overrideRedirectUri ?? profile.redirectUri,
    scope: 'openid profile email',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
    nonce,
  });

  if (options?.promptConsent) {
    params.set('prompt', 'consent');
  }

  return `${idpBaseUrl}/t/${profile.tenantSlug}/authorize?${params.toString()}`;
}

async function verifyIdTokenWithJwks(
  idToken: string,
  jwksUri: string,
  expected: {
    issuer: string;
    audience: string;
    nonce: string;
    tenant: string;
  },
): Promise<{ claims: IdTokenClaims; alg: string; kid: string }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed id_token structure.');
  }

  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeJwtSegment<{ alg?: string; kid?: string }>(headerPart);
  if (header.alg !== 'ES256' || !header.kid) {
    throw new Error(`Unsupported JWT header (alg=${String(header.alg)}, kid=${String(header.kid)}).`);
  }

  const jwksRes = await fetch(jwksUri);
  if (!jwksRes.ok) {
    throw new Error(`Failed to fetch JWKS from ${jwksUri} (HTTP ${jwksRes.status}).`);
  }

  const jwks = (await jwksRes.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
  const matchingJwk = jwks.keys?.find((k) => k.kid === header.kid);
  if (!matchingJwk) {
    throw new Error(`No matching public key found in JWKS for kid="${header.kid}".`);
  }

  const publicKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: matchingJwk.kty,
      crv: matchingJwk.crv,
      x: matchingJwk.x,
      y: matchingJwk.y,
    },
    ECDSA_P256,
    false,
    ['verify'],
  );

  const signatureBytes = base64UrlDecode(signaturePart);
  const signatureValid = await crypto.subtle.verify(
    ECDSA_SHA256,
    publicKey,
    signatureBytes,
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );

  if (!signatureValid) {
    throw new Error('JWKS_SIGNATURE_INVALID: Asymmetric ES256 signature verification failed.');
  }

  const claims = decodeJwtSegment<IdTokenClaims>(payloadPart);
  const nowSec = Math.floor(Date.now() / 1000);

  if (claims.iss !== expected.issuer) {
    throw new Error(`OIDC_ISSUER_MISMATCH: expected "${expected.issuer}", got "${claims.iss}".`);
  }
  if (claims.aud !== expected.audience) {
    throw new Error(`OIDC_AUDIENCE_MISMATCH: expected "${expected.audience}", got "${claims.aud}".`);
  }
  if (claims.exp <= nowSec) {
    throw new Error('OIDC_TOKEN_EXPIRED: id_token has expired.');
  }
  if (claims.nonce !== expected.nonce) {
    throw new Error('OIDC_NONCE_MISMATCH: nonce in id_token does not match browser session.');
  }
  if (claims.tenant !== expected.tenant) {
    throw new Error(
      `OIDC_TENANT_MISMATCH: token belongs to "${claims.tenant}", expected "${expected.tenant}".`,
    );
  }

  return { claims, alg: header.alg, kid: header.kid };
}

async function runCallbackExchange(
  idpBaseUrl: string,
  profile: ServiceProfile,
  search: string,
): Promise<RpSession> {
  const params = new URLSearchParams(search);
  const oidcError = params.get('error');
  const oidcErrorDesc = params.get('error_description');

  if (oidcError) {
    sessionStorage.removeItem(pendingKey(profile.clientId));
    throw new Error(`${oidcError}${oidcErrorDesc ? `: ${oidcErrorDesc}` : ''}`);
  }

  const code = params.get('code');
  const returnedState = params.get('state');
  const rawPending = sessionStorage.getItem(pendingKey(profile.clientId));
  sessionStorage.removeItem(pendingKey(profile.clientId));

  if (!rawPending) {
    throw new Error('OIDC_SESSION_MISSING: No pending PKCE/state record found in sessionStorage.');
  }

  const pending = JSON.parse(rawPending) as PendingAuthState;
  if (!returnedState || returnedState !== pending.state) {
    throw new Error('CSRF_STATE_MISMATCH: Returned state does not match sessionStorage. Flow aborted.');
  }
  if (!code) {
    throw new Error('OIDC_CODE_MISSING: Missing authorization code in callback URL.');
  }

  const tenantBase = `${idpBaseUrl}/t/${profile.tenantSlug}`;
  const tokenRes = await fetch(`${tenantBase}/api/v1/mock-oidc/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: profile.redirectUri,
      client_id: profile.clientId,
      code_verifier: pending.codeVerifier,
    }).toString(),
  });

  const tokenData = (await tokenRes.json().catch(() => null)) as {
    id_token?: string;
    access_token?: string;
    error?: string;
    error_description?: string;
  } | null;

  if (!tokenRes.ok || !tokenData?.id_token || !tokenData.access_token) {
    throw new Error(
      `TOKEN_EXCHANGE_FAILED (${tokenRes.status}): ${tokenData?.error_description || tokenData?.error || 'Unknown error'}`,
    );
  }

  const verified = await verifyIdTokenWithJwks(
    tokenData.id_token,
    `${tenantBase}/.well-known/jwks.json`,
    {
      issuer: tenantBase,
      audience: profile.clientId,
      nonce: pending.nonce,
      tenant: profile.tenantSlug,
    },
  );

  const userinfoRes = await fetch(`${tenantBase}/api/v1/mock-oidc/userinfo`, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const userinfo = userinfoRes.ok
    ? ((await userinfoRes.json()) as Record<string, unknown>)
    : {};

  const session: RpSession = {
    idToken: tokenData.id_token,
    accessToken: tokenData.access_token,
    lastCode: code,
    claims: verified.claims,
    userinfo,
    checks: {
      pkceS256: true,
      stateMatched: true,
      jwksSignatureValid: true,
      issuerAndAudienceValid: true,
      nonceMatched: true,
      tenantMatched: true,
      signingAlg: verified.alg,
      kid: verified.kid,
    },
    authenticatedAt: Date.now(),
  };

  sessionStorage.setItem(sessionKey(profile.clientId), JSON.stringify(session));
  return session;
}

export function completeOidcCallback(
  idpBaseUrl: string,
  profile: ServiceProfile,
  search: string,
): Promise<RpSession> {
  const params = new URLSearchParams(search);
  const cacheKey = `${profile.clientId}:${params.get('code') ?? search}`;
  const existing = inFlightCallbacks.get(cacheKey);
  if (existing) return existing;

  const promise = runCallbackExchange(idpBaseUrl, profile, search);
  inFlightCallbacks.set(cacheKey, promise);
  return promise;
}

export function readRpSession(clientId: string): RpSession | null {
  try {
    const raw = sessionStorage.getItem(sessionKey(clientId));
    if (!raw) return null;
    return JSON.parse(raw) as RpSession;
  } catch {
    return null;
  }
}

export function clearRpSession(clientId: string): void {
  sessionStorage.removeItem(sessionKey(clientId));
  sessionStorage.removeItem(pendingKey(clientId));
}

export function buildGlobalLogoutUrl(idpBaseUrl: string, profile: ServiceProfile): string {
  const params = new URLSearchParams({
    tenant: profile.tenantSlug,
    post_logout_redirect_uri: profile.postLogoutRedirectUri,
  });
  return `${idpBaseUrl}/logout?${params.toString()}`;
}

export async function testCodeReplayAttack(
  idpBaseUrl: string,
  profile: ServiceProfile,
  reusedCode: string,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${idpBaseUrl}/t/${profile.tenantSlug}/api/v1/mock-oidc/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: reusedCode,
      redirect_uri: profile.redirectUri,
      client_id: profile.clientId,
      code_verifier: 'tampered_wrong_verifier',
    }).toString(),
  });
  const body: unknown = await res.json().catch(() => null);
  return { status: res.status, body };
}