# Connect an app to AegisID

AegisID is in early development. It is not ready to protect real accounts. Use it only with test accounts.

This guide shows how your app can sign users in with AegisID. It uses the OpenID Connect authorization code flow with PKCE. Users sign in with a passkey only. AegisID's OIDC support is partial and has not been tested for conformance.

The examples use the production host `https://aegis.lmnfrs.org` and the tenant slug `your-org`. Replace them with your own server and tenant.

## What you need

- An AegisID tenant and its slug, for example `your-org`.
- A tenant admin who can register your app. Registering an app asks the admin to confirm with a passkey.
- A user in the tenant who has a passkey.
- An app server that can make HTTPS requests. The token exchange must run on this server. See [Token exchange](#token-exchange).
- Node 20 or later, or another runtime with Web Crypto, if you use the example code at the end of this guide.
- A callback URL in your app. For example, `https://app.example.com/callback`. For local development, `http://localhost:5174/callback` also works.

Your app is a public client. It has no client secret.

## Register the app

An admin registers your app. Your code cannot do this.

1. Sign in to AegisID as a tenant admin.
2. Open the Services page and click **Add Service**.
3. Fill in the fields.

| Field | Rule |
| --- | --- |
| Service name | 1 to 120 characters. |
| Client ID | 3 to 64 characters. Use lowercase letters, digits, `.`, `_` or `-`. Start with a letter or digit. The form fills it from the name, and you can edit it. It is not a secret. |
| Redirect URI | Exactly one. Use `https://`, or `http://` only for `localhost`, `127.0.0.1` or `[::1]`. No wildcards, no user name or password in the URL, no spaces and no `#` fragment. Up to 2048 characters. AegisID compares it exactly. |
| Scopes | `openid`, `profile` and `email`. `openid` is always on. All three are on by default. |

Then confirm with a passkey when AegisID asks.

The client ID must be unique in the tenant. A duplicate returns `409`.

An admin can also register an app with the [admin API](../api/v1/admin/README.md#oidc-apps). That route also needs the passkey confirmation.

## Discovery

Fetch the discovery document. It gives you the issuer and the endpoint URLs. Read the URLs from this document. Do not hard-code the paths.

The discovery URL is `https://aegis.lmnfrs.org/t/your-org/.well-known/openid-configuration`.

```sh
curl -s https://aegis.lmnfrs.org/t/your-org/.well-known/openid-configuration
```

The fields you need are:

- `issuer`
- `authorization_endpoint`
- `token_endpoint`
- `userinfo_endpoint`
- `jwks_uri`

The document also says that the ID token uses `ES256`, that PKCE uses `S256`, and that the token endpoint auth method is `none`. The response is cached for 5 minutes. See the [discovery reference](../api/v1/oidc/discovery.md).

## PKCE and state

Before you redirect the user, create three values. Keep them on your server, in the user's server-side session.

- `code_verifier`: 43 to 128 characters from `A-Z`, `a-z`, `0-9`, `-`, `.`, `_` and `~`. Create 32 random bytes and encode them as base64url. The result is 43 characters.
- `code_challenge`: the SHA-256 hash of the verifier, encoded as base64url with no padding. It is always 43 characters.
- `state`: a random string. Create 32 random bytes and encode them as base64url. AegisID sends it back unchanged.

Use `code_challenge_method=S256`. AegisID rejects `plain`.

Do not send the verifier to the browser. The browser only needs the authorize URL.

## Authorize request

Send the user's browser to the `authorization_endpoint` with a GET request. The URL looks like this. Replace the placeholders.

```text
https://aegis.lmnfrs.org/t/your-org/api/v1/oidc/authorize?client_id=my-app&redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback&response_type=code&scope=openid%20profile%20email&state=<state>&code_challenge=<code challenge>&code_challenge_method=S256
```

| Parameter | Required | Value |
| --- | --- | --- |
| `client_id` | Yes | Your app's client ID. Send it once. |
| `redirect_uri` | Yes | The redirect URI you registered, exactly as registered. Send it once. |
| `response_type` | Yes | `code`. |
| `scope` | Yes | Space-separated names, for example `openid profile email`. Must include `openid`. Each name must be enabled for your app. At most 512 characters. |
| `state` | Yes, in practice | A random string of at most 512 characters. AegisID does not reject a missing `state`, but your callback check needs it. Send it once. |
| `code_challenge` | Yes | The S256 challenge, 43 base64url characters. |
| `code_challenge_method` | Yes | `S256`. |
| `nonce` | No. Do not send it | AegisID ignores it. The ID token has no `nonce` claim. |

AegisID ignores any other query parameter.

If the user has no AegisID session, AegisID sends the browser to the sign-in page at `/t/your-org/login`. After the user signs in with a passkey, AegisID returns the browser to the same authorize request. Your app does not see this as an error.

## Callback

AegisID sends the browser back to your `redirect_uri`. There are two cases.

**Success.** The query string has `code`, `state` and `iss`.

```text
https://app.example.com/callback?code=<code>&state=<state>&iss=https%3A%2F%2Faegis.lmnfrs.org%2Ft%2Fyour-org
```

Your app must do these things, in order:

1. Check that `state` equals the value you saved. If it does not, stop.
2. Check that `iss` equals the `issuer` from discovery. If it does not, stop.
3. Exchange `code` within 60 seconds. A code works only once.

**Error.** The query string has `error`, `error_description`, `state` and `iss`. Check `state` and `iss` first, as in the success case. Then read the error. The possible values are `unsupported_response_type`, `invalid_scope` and `invalid_request`.

Some failures never reach your callback. If `client_id` or `redirect_uri` is wrong, or the app is disabled, AegisID shows a plain text `400` page with the message `Invalid client or redirect_uri`. It does not redirect.

## Token exchange

Your app server sends a POST request to the `token_endpoint`. The body is form-encoded.

| Field | Value |
| --- | --- |
| `grant_type` | `authorization_code` |
| `code` | The `code` from the callback. |
| `redirect_uri` | The same value you sent in the authorize request. |
| `client_id` | Your client ID. |
| `code_verifier` | The verifier you saved for this login. |

```sh
curl -s -X POST https://aegis.lmnfrs.org/t/your-org/api/v1/oidc/token \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=authorization_code' \
  --data-urlencode 'code=<code from the callback>' \
  --data-urlencode 'redirect_uri=https://app.example.com/callback' \
  --data-urlencode 'client_id=my-app' \
  --data-urlencode 'code_verifier=<code verifier>'
```

A successful response is JSON:

```json
{"access_token":"<jwt>","token_type":"Bearer","expires_in":3600,"id_token":"<jwt>","scope":"openid profile email"}
```

Both tokens are ES256 JWTs. Both expire 3600 seconds after they are issued. AegisID does not return a refresh token. When the tokens expire, the user must sign in again.

**The token exchange must run on your server.** The token endpoint sends no CORS headers, and it has no OPTIONS handler. A browser cannot read its response, so browser JavaScript cannot exchange the code. The same applies to UserInfo. Your server has no secret to protect, because the client is public. Your server only holds the verifier for one login.

AegisID limits this endpoint to about 10 requests per minute for each tenant and client IP. The limit is approximate. Your server's calls all share its IP address, so they share this limit. See [Common errors](#common-errors).

## Check the ID token

The ID token is a JWT with three parts: `header.payload.signature`. Check it before you trust any claim.

1. **Header.** `alg` must be `ES256`. `kid` names the signing key.
2. **Signature.** Fetch `jwks_uri`. Find the key whose `kid` matches the header. Verify the signature with Web Crypto, using ECDSA P-256 and SHA-256. The JWT signature is the raw `r` and `s` values, which is the format Web Crypto expects, so you do not convert it.
3. **Claims.**
   - `iss` must equal the `issuer` from discovery.
   - `aud` must equal your `client_id`. In AegisID, `aud` is a single string.
   - `exp` is a Unix time in seconds. It must be in the future.

Use `sub` as the stable user ID in your system. It is the AegisID user ID.

The ID token has no `nonce` claim, so you cannot check a nonce. It also has no `email` claim. Call UserInfo to get the email. The full example is at the end of this guide, and the [JWKS reference](../api/v1/oidc/jwks.md) lists the key fields.

## UserInfo

Send a GET or POST request to the `userinfo_endpoint`. Put the access token in the `Authorization` header. Do not send the ID token. AegisID rejects an ID token with `401 invalid_token`.

```sh
curl -s https://aegis.lmnfrs.org/t/your-org/api/v1/oidc/userinfo \
  -H 'Authorization: Bearer <access token>'
```

The response is JSON. It has only the claims that your granted scopes allow:

```json
{"sub":"<user id>","preferred_username":"alice","email":"alice@example.com","email_verified":true}
```

Responses have `Cache-Control: no-store`. See the [UserInfo reference](../api/v1/oidc/userinfo.md).

## Scopes and claims

| Scope | ID token | UserInfo |
| --- | --- | --- |
| `openid` | Always present. Gives `iss`, `aud`, `sub`, `iat`, `exp` and `jti`. | Required. Without it, UserInfo returns `403`. |
| `profile` | `preferred_username` | `preferred_username` |
| `email` | Not included. | `email` and `email_verified`. Included only when the user has an email address. `email_verified` is `true` only when the user verified it. |

Scope rules:

- Scope names are space-separated and case-sensitive. The list must include `openid`.
- AegisID ignores names it does not support, such as `offline_access`.
- A supported name that is not enabled for your app returns `invalid_scope`.
- AegisID removes duplicate names.
- The `scope` in the token response shows the names that were granted.

See the [scopes section](../api/v1/oidc/README.md#scopes) of the reference.

## Common errors

**Authorize** (`GET .../oidc/authorize`)

| Response | Cause |
| --- | --- |
| `400` text `Invalid client or redirect_uri` | The client ID is unknown or disabled. Or the redirect URI does not match exactly. Or `client_id` or `redirect_uri` is missing or appears twice. AegisID does not redirect. |
| `404` JSON `Unknown tenant` | No tenant has this slug. |
| `302` with `error=unsupported_response_type` | `response_type` is not `code`. |
| `302` with `error=invalid_scope` | `scope` is missing, malformed or too long. Or it does not include `openid`. Or it names a scope that is not enabled for your app. |
| `302` with `error=invalid_request` | `code_challenge_method` is not `S256`. Or `code_challenge` is not 43 base64url characters. Or `state` appears twice or is too long. |
| `500` text `Server error` | AegisID failed. Try again later. |

**Token** (`POST .../oidc/token`). Errors are JSON with an `error` field.

| Status and `error` | Cause |
| --- | --- |
| `400` `invalid_request` | The `Content-Type` is not form-encoded. A field is missing or repeated. `code_verifier` does not match the required format. `code` is longer than 256 characters. The tenant slug is unknown. |
| `400` `unsupported_grant_type` | `grant_type` is not `authorization_code`. |
| `400` `invalid_grant` | The code is unknown, already used or expired. `client_id` or `redirect_uri` differs from the authorize request. The PKCE check failed. The app is disabled. The user is suspended or missing. A scope was disabled after the code was issued. A code is used up after any `invalid_grant`. |
| `429` `{"ok":false,"error":"Too many requests"}` | More than 10 token requests per minute from one IP address for this tenant. The response has `Retry-After: 60`. |
| `500` `server_error` | AegisID failed. |

**UserInfo** (`GET or POST .../oidc/userinfo`)

| Status and `error` | Cause |
| --- | --- |
| `401` `invalid_request` | The `Authorization` header is missing. |
| `401` `invalid_token` | The header is not `Bearer <token>`. The token is expired, is an ID token or is otherwise invalid. The user is suspended. The app is disabled. A scope in the token is no longer enabled for the app. |
| `403` `insufficient_scope` | The token does not include `openid`. Tokens from this flow always include it, so you should not see this. |
| `500` `server_error` | AegisID failed. |

## When an app or a user is disabled

**The app is disabled.** An admin can set an app to disabled.

- Authorize refuses the app the same way as an unknown app. It returns the `400` text response. No new code is issued.
- Unused codes for the app are deleted when the app is disabled. Token refuses any code with `invalid_grant`.
- UserInfo refuses the app's access tokens with `401 invalid_token` at once. This happens even before the token expires.
- ID tokens that were already issued stay valid for a service that only checks the signature. They stay valid until their `exp`, which is up to 60 minutes after issue. AegisID does not check ID tokens after issue.
- Re-enabling the app lets sign-in work again with the same client ID.

**The user is suspended.** An admin can suspend a user.

- AegisID deletes the user's sessions and unused codes in the same change.
- Authorize sends the browser to sign-in. The user cannot finish sign-in. After a valid passkey check, sign-in returns `403` with the code `ACCOUNT_DISABLED`.
- Token refuses any code for the user with `invalid_grant`.
- UserInfo refuses the user's access tokens with `401 invalid_token` at once.
- ID tokens that were already issued stay valid for a service that only checks the signature, until their `exp`. That is up to 60 minutes.
- Your app's own session is not affected by AegisID. It lasts as long as your app decides. To end it at once, call UserInfo and end the session when it fails.
- Reactivating the user restores sign-in with the same passkeys. Old sessions and codes stay deleted.

See [ADR 0012](../adr/0012-suspension-and-roles.md) for the suspension rules.

## Not supported yet

- **Nonce.** AegisID ignores the `nonce` parameter. The ID token has no `nonce` claim. Do not send one, and do not require one. Use PKCE and `state`.
- **Logout from your app.** There is no end-session endpoint, and discovery does not advertise one. Ending your app's session does not end the AegisID session. An AegisID session lasts up to 8 hours.
- **Client secrets.** Only public clients are supported. The token endpoint auth method is `none`.
- **Refresh tokens.** There are none. The only grant type is `authorization_code`.
- **Token revocation and introspection.** There are none.
- **Consent screen.** AegisID does not ask the user to approve your app.
- **CORS on the token and UserInfo endpoints.** Browser JavaScript cannot call them. Call them from your server.
- **Other claims.** The ID token has no `at_hash`, `auth_time`, `acr`, `amr`, `email` or `name` claim. UserInfo returns only the username and email.
- **Other request parameters.** `prompt`, `max_age` and `login_hint` are ignored. Only the query response mode is supported.
- **More than one redirect URI per app.**
- **Key rotation.** The JWKS endpoint lists one signing key. This guide does not describe a rotation procedure.
- **Rate limits on authorize and UserInfo.** Only the token endpoint is rate limited.

See the [not implemented list](../api/v1/oidc/README.md#not-implemented) for the full reference.

## Example code

This example runs on your server. It uses only Web APIs: `fetch`, `crypto.subtle`, `TextEncoder`, `URL` and `URLSearchParams`. It has no libraries. It covers PKCE, the authorize URL, the state check, the token exchange, ID token verification with JWKS, and UserInfo.

Store `session` on your server, keyed by a cookie that only your app reads. Replace the constants with your values.

```js
const TENANT_BASE = "https://aegis.lmnfrs.org/t/your-org";
const CLIENT_ID = "my-app";
const REDIRECT_URI = "https://app.example.com/callback";

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(text) {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
}

function randomString() {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
}

async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

export async function loadDiscovery() {
  const res = await fetch(`${TENANT_BASE}/.well-known/openid-configuration`);
  if (!res.ok) throw new Error(`Discovery failed: ${res.status}`);
  return res.json();
}

// Step 1: create PKCE values and state, save them on the server, and return the authorize URL.
export async function startLogin(session, discovery) {
  const codeVerifier = randomString();
  const codeChallenge = base64UrlEncode(await sha256(codeVerifier));
  const state = randomString();
  session.pkce = { codeVerifier, state };

  const url = new URL(discovery.authorization_endpoint);
  url.search = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: "openid profile email",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString(); // Redirect the browser here.
}

// Step 2: on the callback, check state and iss, exchange the code, then verify and read.
export async function finishLogin(session, discovery, callbackUrl) {
  const params = new URL(callbackUrl).searchParams;
  const saved = session.pkce;
  delete session.pkce; // Use the saved values once.
  if (!saved || params.get("state") !== saved.state) throw new Error("State mismatch");
  if (params.get("iss") !== discovery.issuer) throw new Error("Issuer mismatch");
  if (params.has("error")) throw new Error(`AegisID error: ${params.get("error")}`);

  const tokenRes = await fetch(discovery.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: params.get("code") ?? "",
      redirect_uri: REDIRECT_URI,
      client_id: CLIENT_ID,
      code_verifier: saved.codeVerifier,
    }),
  });
  const tokens = await tokenRes.json();
  if (!tokenRes.ok) throw new Error(`Token exchange failed: ${tokens.error}`);

  const idClaims = await verifyIdToken(tokens.id_token, discovery);
  const userinfo = await fetchUserinfo(discovery, tokens.access_token);
  return { sub: idClaims.sub, idClaims, userinfo };
}

// Verifies the ES256 signature with the JWKS key that has the same kid, then checks iss, aud and exp.
async function verifyIdToken(idToken, discovery) {
  const [headerPart, payloadPart, signaturePart] = idToken.split(".");
  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerPart)));
  if (header.alg !== "ES256" || typeof header.kid !== "string") {
    throw new Error("Unexpected ID token header");
  }

  const jwksRes = await fetch(discovery.jwks_uri);
  if (!jwksRes.ok) throw new Error(`JWKS failed: ${jwksRes.status}`);
  const { keys } = await jwksRes.json();
  const jwk = keys.find((key) => key.kid === header.kid && key.kty === "EC" && key.crv === "P-256");
  if (!jwk) throw new Error("No JWKS key matches the ID token kid");

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    base64UrlDecode(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  if (!valid) throw new Error("Bad ID token signature");

  const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadPart)));
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== discovery.issuer) throw new Error("Bad iss");
  if (claims.aud !== CLIENT_ID) throw new Error("Bad aud");
  if (typeof claims.exp !== "number" || claims.exp <= now) throw new Error("ID token expired");
  return claims;
}

// Step 3: read profile and email with the access token. The ID token is not accepted here.
async function fetchUserinfo(discovery, accessToken) {
  const res = await fetch(discovery.userinfo_endpoint, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`UserInfo failed: ${res.status}`);
  return res.json();
}
```
