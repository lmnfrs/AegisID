import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";

export type SoftwareAuthenticator = {
  id: string;
  rawId: Uint8Array<ArrayBuffer>;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  cosePublicKey: Uint8Array<ArrayBuffer>;
};

function concatBytes(...chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function uint32BE(value: number): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setUint32(0, value >>> 0, false);
  return new Uint8Array(buf);
}

function uint16BE(value: number): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(2);
  new DataView(buf).setUint16(0, value & 0xffff, false);
  return new Uint8Array(buf);
}

function encodeDerInt(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) {
    start++;
  }
  const trimmed = bytes.slice(start);
  const needsZeroPad = (trimmed[0] & 0x80) !== 0;
  const out = new Uint8Array(2 + (needsZeroPad ? 1 : 0) + trimmed.length);
  out[0] = 0x02;
  out[1] = (needsZeroPad ? 1 : 0) + trimmed.length;
  if (needsZeroPad) {
    out[2] = 0x00;
    out.set(trimmed, 3);
  } else {
    out.set(trimmed, 2);
  }
  return out;
}

/**
 * Converts a WebCrypto P1363 ECDSA signature (64 bytes r || s) into ASN.1 DER
 * expected by @simplewebauthn/server.
 */
export function wrapP1363ToDer(p1363: Uint8Array): Uint8Array<ArrayBuffer> {
  if (p1363.length !== 64) {
    throw new Error(`Expected 64-byte P-256 P1363 signature, got ${p1363.length}`);
  }
  const r = encodeDerInt(p1363.slice(0, 32));
  const s = encodeDerInt(p1363.slice(32, 64));
  const totalLen = r.length + s.length;
  const out = new Uint8Array(2 + totalLen);
  out[0] = 0x30;
  out[1] = totalLen;
  out.set(r, 2);
  out.set(s, 2 + r.length);
  return out;
}

export async function createSoftwareAuthenticator(
  credentialIdBase64Url?: string,
): Promise<SoftwareAuthenticator> {
  const keyPair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;

  const jwk = (await crypto.subtle.exportKey("jwk", keyPair.publicKey)) as JsonWebKey;
  if (!jwk.x || !jwk.y) throw new Error("Missing EC public key coordinates");

  const xBytes = new Uint8Array(isoBase64URL.toBuffer(jwk.x));
  const yBytes = new Uint8Array(isoBase64URL.toBuffer(jwk.y));

  // COSE EC2 key: kty=2 (EC2), alg=-7 (ES256), crv=1 (P-256), x=-2, y=-3
  const coseMap = new Map<number, unknown>([
    [1, 2],
    [3, -7],
    [-1, 1],
    [-2, xBytes],
    [-3, yBytes],
  ]);
  const encodedCose = isoCBOR.encode(coseMap);
  const cosePublicKey = new Uint8Array(encodedCose.slice(0));

  const rawId = credentialIdBase64Url
    ? new Uint8Array(isoBase64URL.toBuffer(credentialIdBase64Url))
    : crypto.getRandomValues(new Uint8Array(32));
  const id = isoBase64URL.fromBuffer(rawId);

  return {
    id,
    rawId,
    privateKey: keyPair.privateKey,
    publicKey: keyPair.publicKey,
    cosePublicKey,
  };
}

export async function buildRegistrationResponse(input: {
  authenticator: SoftwareAuthenticator;
  challenge: string;
  origin: string;
  rpId: string;
  counter?: number;
}): Promise<RegistrationResponseJSON> {
  const { authenticator, challenge, origin, rpId, counter = 0 } = input;
  const rpIdHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rpId)),
  );
  // UP (0x01) | UV (0x04) | AT (0x40) = 0x45
  const flags = new Uint8Array([0x45]);
  const aaguid = new Uint8Array(16);
  const authData = concatBytes(
    rpIdHash,
    flags,
    uint32BE(counter),
    aaguid,
    uint16BE(authenticator.rawId.length),
    authenticator.rawId,
    authenticator.cosePublicKey,
  );

  const attestationMap = new Map<string, unknown>([
    ["fmt", "none"],
    ["attStmt", new Map()],
    ["authData", authData],
  ]);
  const attestationObject = isoCBOR.encode(attestationMap);
  const clientDataJSON = new TextEncoder().encode(
    JSON.stringify({
      type: "webauthn.create",
      challenge,
      origin,
      crossOrigin: false,
    }),
  );

  return {
    id: authenticator.id,
    rawId: authenticator.id,
    response: {
      clientDataJSON: isoBase64URL.fromBuffer(clientDataJSON),
      attestationObject: isoBase64URL.fromBuffer(attestationObject),
      transports: ["internal"],
    },
    clientExtensionResults: {},
    type: "public-key",
    authenticatorAttachment: "platform",
  };
}

export async function buildAuthenticationResponse(input: {
  authenticator: SoftwareAuthenticator;
  challenge: string;
  origin: string;
  rpId: string;
  signCount: number;
  userHandle?: Uint8Array;
}): Promise<AuthenticationResponseJSON> {
  const { authenticator, challenge, origin, rpId, signCount, userHandle } = input;
  const rpIdHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rpId)),
  );
  // UP (0x01) | UV (0x04) = 0x05
  const flags = new Uint8Array([0x05]);
  const authData = concatBytes(rpIdHash, flags, uint32BE(signCount));

  const clientDataBytes = new TextEncoder().encode(
    JSON.stringify({
      type: "webauthn.get",
      challenge,
      origin,
      crossOrigin: false,
    }),
  );
  const clientDataHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", clientDataBytes),
  );
  const signedData = concatBytes(authData, clientDataHash);
  const p1363Sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      authenticator.privateKey,
      signedData,
    ),
  );
  const derSig = wrapP1363ToDer(p1363Sig);

  return {
    id: authenticator.id,
    rawId: authenticator.id,
    response: {
      clientDataJSON: isoBase64URL.fromBuffer(clientDataBytes),
      authenticatorData: isoBase64URL.fromBuffer(authData),
      signature: isoBase64URL.fromBuffer(derSig),
      ...(userHandle ? { userHandle: isoBase64URL.fromBuffer(userHandle) } : {}),
    },
    clientExtensionResults: {},
    type: "public-key",
    authenticatorAttachment: "platform",
  };
}
