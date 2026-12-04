# API reference: OIDC routes

This document describes the HTTP behavior implemented in `src/worker/oidc/` (OIDC routes), mounted at `/t/:slug/api/v1/oidc` by `src/worker/index.ts`. Examples use the local development origin `http://localhost:5173`. Every response is described from the handler code. No other behavior is documented.

This is an authorization code flow with PKCE (`S256`). It is partial and not conformance-tested. It makes no OIDC conformance or AAL2 claim. Design background: [ADR 0008](../../adr/0008-pkce-and-sessions.md).

## Route summary

| Method | Path | Gate | Auth | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/t/:slug/api/v1/oidc/authorize` | Always on | Session cookie | Redirect a signed-in user back to the client with a code |
| POST | `/t/:slug/api/v1/oidc/token` | Always on | None (PKCE bound) | Exchange a code for an `id_token` and an `access_token` |
| GET or POST | `/t/:slug/api/v1/oidc/userinfo` | Always on | `Authorization: Bearer` access token | Return the user's claims for a valid access token |

All three routes are registered unconditionally. They are not dev-gated. Other methods on these paths are not registered and get the default `404 Not Found` plain-text response.

## Authentication

- `authorize` reads the session cookie. The cookie is `__Host-aegis_session` on https and `aegis_session` on http. The Worker looks up the session by the SHA-256 of the cookie value and by tenant. A session from another tenant does not count. Without a valid session, `authorize` redirects to sign-in.
- `token` has no session or client secret. The code is bound to the PKCE `code_verifier`, the `client_id` and the `redirect_uri`.
- `userinfo` has no session. It reads the access token from the `Authorization` header. Only the access token is accepted, not the `id_token`.
- `token` runs `authRateLimit` (see [ADR 0005](../../adr/0005-rate-limiting.md)). `authorize` does not run it. `userinfo` does not run it either. It is guarded by the token, and clients share IPs.

## Before you start

- **Issuer.** The issuer is `<origin>/t/<slug>`, for example `http://localhost:5173/t/acme`. The Worker computes the origin from `RP_ORIGIN`.
- **Client registration.** A client must exist in the `oidc_clients` table before `authorize` accepts it. The client is public: there is no secret, and `token` does not read `client_secret`. Each client has exactly one `redirect_uri`. Both `authorize` and `token` compare it as an exact string.
- **Registration is manual.** There is no admin API. Add a row with Wrangler, as described in [ADR 0008, Registering a client](../../adr/0008-pkce-and-sessions.md#registering-a-client):

  ```sh
  pnpm exec wrangler d1 execute DB --local --command "INSERT INTO oidc_clients (tenant_id, client_id, name, redirect_uri, created_at) VALUES ('<tenant uuid>', '<client id>', '<name>', '<redirect uri>', <epoch ms>)"
  ```

  `tenant_id` is the UUID from `tenants.id`, not the slug. The Worker does not check that `redirect_uri` starts with `https://`. The operator must follow that rule.
- **No discovery and no JWKS.** The Worker has no discovery document and no JWKS endpoint. Client developers must hardcode the authorize and token URLs and the issuer. Clients cannot verify token signatures yet.

## Flow

1. Generate a `code_verifier`, its `code_challenge`, a `state` and, optionally, a `nonce`. Keep the verifier and state in the client session.
2. Redirect the browser to `/t/<slug>/api/v1/oidc/authorize` with `client_id`, `redirect_uri`, `response_type=code`, `scope` (containing `openid`), `state`, `nonce`, `code_challenge` and `code_challenge_method=S256`.
3. When the browser comes back to `redirect_uri`, read `code`, `state` and `iss`. Stop if `state` does not match the saved value. Stop if `iss` is not the expected issuer.
4. From the client backend, POST to `/t/<slug>/api/v1/oidc/token` with `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id` and `code_verifier`.
5. Read the `id_token` claims. Check `aud` (the `client_id`), `iss`, `exp` and `nonce` if one was sent. Signature checks are not possible yet (see [Not implemented](#not-implemented)).
6. To read the user's username and email, call `userinfo` with the `access_token` in the `Authorization: Bearer` header (see [GET|POST userinfo](#getpost-tslugapiv1oidcuserinfo)).

The user sees the sign-in page only when there is no session. The Worker sends the browser to `/t/<slug>/login?return=<authorize path and query>`. The login page at `/t/<slug>/login` asks for a passkey. After a successful sign-in, the browser returns to the same authorize request, which then redirects to `redirect_uri`. The Worker has no consent step, so the user is not asked to approve the client.

Node snippet to make the verifier and challenge:

```js
import { createHash, randomBytes } from "node:crypto";

const codeVerifier = randomBytes(32).toString("base64url"); // 43 characters
const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url"); // 43 characters
```

## GET /t/:slug/api/v1/oidc/authorize

Starts the flow for a signed-in user. Parameters are read from the query string. The Worker checks them in the order below, and the first failed check decides the response.

**Query parameters**

| Name | Required | Rules |
| --- | --- | --- |
| `client_id` | Yes | Must be a row in `oidc_clients` for this tenant. Must appear once. |
| `redirect_uri` | Yes | Must equal the registered `redirect_uri` exactly. Must appear once. |
| `response_type` | Yes | Must be `code`. |
| `scope` | Yes | Space-separated. Must contain `openid` as a whole word. Only `openid`, `profile` and `email` are kept. Other values are dropped without an error, and duplicates are removed. |
| `state` | No | At most 512 characters. Must appear once. Echoed back when valid. |
| `nonce` | No | At most 512 characters. Must appear once. Copied into the `id_token`. |
| `code_challenge` | Yes | Exactly 43 base64url characters (`A-Z`, `a-z`, `0-9`, `_`, `-`). |
| `code_challenge_method` | Yes | Must be `S256`. `plain` is rejected. |

A parameter that appears more than once counts as invalid. A missing required parameter is also an error at its own check.

**Request**

- No body. The session cookie must be sent.

**Response**

Checks run in this order.

| Order | Status | Content-Type | Body or redirect | Condition |
| --- | --- | --- | --- | --- |
| 1 | `400` | `application/json` | `{"error": "Invalid tenant slug"}` | Slug fails `^[a-z0-9-]{1,63}$`. |
| 2 | `404` | `application/json` | `{"error": "Unknown tenant"}` | No tenant with this slug. |
| 3 | `400` | `text/plain` | `Invalid client or redirect_uri` | `client_id` or `redirect_uri` missing or repeated; no `oidc_clients` row for this tenant and `client_id`; or `redirect_uri` differs from the registered value. **No redirect is sent.** |
| 4 | `302` | Location | `redirect_uri` with `error=unsupported_response_type` | `response_type` is not exactly `code`. |
| 5 | `302` | Location | `redirect_uri` with `error=invalid_scope` | `scope` missing, repeated, or has no `openid` word. |
| 6 | `302` | Location | `redirect_uri` with `error=invalid_request` | `code_challenge_method` is not `S256`, or missing, or repeated. |
| 7 | `302` | Location | `redirect_uri` with `error=invalid_request` | `code_challenge` missing, repeated, or not 43 base64url characters. |
| 8 | `302` | Location | `redirect_uri` with `error=invalid_request` | `state` repeated or longer than 512 characters. `state` is not echoed. |
| 9 | `302` | Location | `redirect_uri` with `error=invalid_request` | `nonce` repeated or longer than 512 characters. |
| 10 | `302` | Location | `/t/<slug>/login?return=<encoded path and query>` | No valid session for this tenant. No code is created. |
| 11 | `302` | Location | `redirect_uri` with `code`, `state` and `iss` | Success. `Cache-Control: no-store` is set. |
| 12 | `500` | `text/plain` | `Server error` | Any exception in the lookup or insert (for example a database error). |

Error redirects (steps 4 to 9) set `error`, `error_description` with a short English message, and `iss` on `redirect_uri`. `state` is set only when it is valid. The parameters are added to the query string of `redirect_uri`.

The `iss` value is the issuer, `<origin>/t/<slug>`.

Behavior to know:

- Steps 1, 2 and 3 never redirect. Until `client_id` and `redirect_uri` match a registered client, the Worker does not send the browser to `redirect_uri`.
- Checks 4 to 9 run before the session check, so a request with bad parameters gets an error redirect and never reaches sign-in.
- The code is 32 random bytes encoded as base64url. Only its SHA-256 is stored, in `auth_codes`, with the `client_id`, `redirect_uri`, `code_challenge`, `scope`, `nonce` and user id. The code expires 60 seconds after creation and is single use (see `POST /token`).
- Expired rows in `auth_codes` are deleted when a new code is created.
- The scope stored with the code is the granted set. It is the requested scope, filtered to `openid`, `profile` and `email`, in the order first requested, with duplicates removed. `/token` returns this set as `scope`.
- There is no per-client scope allow-list. Any registered client may request `openid`, `profile` or `email`. There is no consent screen.

**Request parameters example**

```sh
curl -i 'http://localhost:5173/t/acme/api/v1/oidc/authorize?client_id=<client id>&redirect_uri=http%3A%2F%2Flocalhost%3A5174%2Fcallback&response_type=code&scope=openid&state=<state>&nonce=<nonce>&code_challenge=<code challenge>&code_challenge_method=S256' \
  -b 'aegis_session=<session cookie value>'
```

A successful response is a `302` with a `Location` such as `http://localhost:5174/callback?code=<code>&state=<state>&iss=http%3A%2F%2Flocalhost%3A5173%2Ft%2Facme`.

## POST /t/:slug/api/v1/oidc/token

Exchanges a code for tokens. Unauthenticated. The PKCE `code_verifier` binds the code to the client that started the flow. Responses always have `Cache-Control: no-store` and `Pragma: no-cache`, except the `429` from the rate limiter (see below).

**Headers**

- `Content-Type` must start with `application/x-www-form-urlencoded`. The check ignores case, and parameters such as `; charset=utf-8` are allowed. Any other type gets `invalid_request`.

**Body** (form-encoded)

| Field | Required | Rules |
| --- | --- | --- |
| `grant_type` | Yes | Must be `authorization_code`. |
| `code` | Yes | String, at most 256 characters. |
| `redirect_uri` | Yes | Must equal the `redirect_uri` used in `authorize`. |
| `client_id` | Yes | Must equal the `client_id` the code was issued to. |
| `code_verifier` | Yes | Must match `^[A-Za-z0-9\-._~]{43,128}$`. |

A field that appears more than once is treated as missing.

**Response: success**

| Status | Content-Type | Body | Condition |
| --- | --- | --- | --- |
| `200` | `application/json` | `{"access_token": "<jwt>", "token_type": "Bearer", "expires_in": 3600, "id_token": "<jwt>", "scope": "<scope>"}` | Code valid, PKCE matches, and the user still exists. |

Fields:

| Field | Value |
| --- | --- |
| `access_token` | ES256 JWT, see [Tokens](#tokens). |
| `token_type` | Always `Bearer`. |
| `expires_in` | `3600` seconds. |
| `id_token` | ES256 JWT, see [Tokens](#tokens). |
| `scope` | The granted scope stored with the code. Only `openid`, `profile` and `email` appear. Unknown scopes from the authorize request are not returned. |

**Response: errors**

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"error": "invalid_request"}` | Slug invalid; `Content-Type` wrong; body cannot be parsed; `grant_type`, `code`, `redirect_uri`, `client_id` or `code_verifier` missing, repeated, or not a string; `code_verifier` fails the pattern; `code` longer than 256 characters; or no tenant with this slug. These checks run before the code is deleted, so the code is not used up. |
| `400` | `{"error": "unsupported_grant_type"}` | `grant_type` is present and is not `authorization_code`. The code is not used up. |
| `400` | `{"error": "invalid_grant"}` | After the code lookup: no row for this code; the code is expired; the code belongs to another tenant; `client_id` differs from the code's client; `redirect_uri` differs from the code's `redirect_uri`; the PKCE check fails; or the user row no longer exists. The code is used up in every one of these cases. |
| `429` | `{"ok": false, "error": "Too many requests"}` | `authRateLimit` limit reached for this tenant slug and client IP. Header `Retry-After: 60`. This response has no `Cache-Control` or `Pragma` header, because the limiter runs before the handler sets them. |
| `500` | `{"error": "server_error"}` | Unexpected exception after the form checks, for example a database error or a missing `kid` in `JWT_PRIVATE_JWK`. |

**Single use.** The code row is deleted with `DELETE ... RETURNING` before the expiry, client, redirect, PKCE and user checks. A request that reaches the delete uses up the code, even if it is then rejected. The delete is not limited to the tenant in the path. A request with a malformed body or a bad `code_verifier` does not reach the delete, so the code is still valid for a retry with a correct request.

**Example**

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/oidc/token \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'grant_type=authorization_code' \
  --data-urlencode 'code=<code from the redirect>' \
  --data-urlencode 'redirect_uri=http://localhost:5174/callback' \
  --data-urlencode 'client_id=<client id>' \
  --data-urlencode 'code_verifier=<code verifier>'
```

Expected response body shape:

```json
{"access_token":"<jwt>","token_type":"Bearer","expires_in":3600,"id_token":"<jwt>","scope":"openid"}
```

## GET|POST /t/:slug/api/v1/oidc/userinfo

Returns claims about the user in the `access_token`. Both `GET` and `POST` run the same handler. The route is not dev-gated.

**Headers**

- `Authorization: Bearer <access_token>` is required. The scheme is case-insensitive. The header must be `Bearer`, one space, then the token. The token may be at most 4096 characters.
- Only the access token is accepted. An `id_token` has its `aud` set to the `client_id`, so it is rejected with `invalid_token`.

**Request**

- No body. No query parameters are read.

**Response: success**

| Status | Content-Type | Body | Condition |
| --- | --- | --- | --- |
| `200` | `application/json` | JSON object with the claims below | Token valid, `scope` contains `openid`, and the user row exists. |

Claims:

| Claim | Included when | Value |
| --- | --- | --- |
| `sub` | Always | The user id. |
| `preferred_username` | `scope` contains `profile` | The username. |
| `email` | `scope` contains `email` and the user has an email | The email address. |
| `email_verified` | Same as `email` | `true` when `email_verified_at` is set, otherwise `false`. |

The values come from the `users` row at request time. A `profile` or `email` change is visible on the next call. The `scope` and `sub` come from the token.

**Response: errors**

| Status | `WWW-Authenticate` | Body | Condition |
| --- | --- | --- | --- |
| `400` | None | `{"error": "invalid_request"}` | Slug fails `^[a-z0-9-]{1,63}$`. |
| `401` | `Bearer` | `{"error": "invalid_request"}` | No `Authorization` header. |
| `401` | `Bearer error="invalid_token"` | `{"error": "invalid_token"}` | Header is not `Bearer <token>`; token longer than 4096 characters; no tenant with this slug; bad signature; wrong issuer or audience; expired token; or no user row for `sub`. |
| `403` | `Bearer error="insufficient_scope", scope="openid"` | `{"error": "insufficient_scope"}` | Token `scope` does not contain `openid`. |
| `500` | None | `{"error": "server_error"}` | Unexpected exception, for example a database error or a bad `JWT_PRIVATE_JWK`. |

Every response, including errors, has `Cache-Control: no-store` and `Pragma: no-cache`.

**Behavior to know**

- The route is not rate limited. It is guarded by the token, and clients share IPs.
- Tokens cannot be revoked before they expire (60 minutes). A deleted user gets `invalid_token` on the next call.
- Only the claims above are returned. There is no full name, date of birth or other personal attribute yet. Those need new columns and an encryption decision first.
- Clients cannot verify the token signature yet. There is no JWKS (see [Not implemented](#not-implemented)).

**Example**

```sh
curl -i http://localhost:5173/t/acme/api/v1/oidc/userinfo \
  -H 'Authorization: Bearer <access token>'
```

Example response body for a token with scope `openid profile email`:

```json
{"sub":"<user id>","preferred_username":"alice","email":"alice@example.com","email_verified":true}
```

---

## Tokens

Both tokens are ES256 JWTs signed with the key in `JWT_PRIVATE_JWK`. The header is `{"alg": "ES256", "typ": "JWT", "kid": "<kid>"}`, where `kid` is the `kid` field of `JWT_PRIVATE_JWK`. Both tokens expire 3600 seconds (60 minutes) after issue. There is no refresh token.

**`id_token` claims**

| Claim | Value |
| --- | --- |
| `iss` | `<origin>/t/<slug>` |
| `aud` | The `client_id` of the code |
| `sub` | The user id |
| `preferred_username` | The username |
| `iat` | Issue time, seconds since epoch |
| `exp` | `iat` + 3600 |
| `jti` | Random UUID |
| `nonce` | Present only when the authorize request had a `nonce`. An empty `nonce=` is included as an empty string. |

**`access_token` claims**

| Claim | Value |
| --- | --- |
| `iss`, `sub`, `preferred_username`, `iat`, `exp`, `jti` | Same as the `id_token` |
| `aud` | `aegisid-oidc-access` |
| `scope` | The granted scope stored with the code, for example `openid profile email`. Always present. |
| `client_id` | The `client_id` the code was issued to. |

The `access_token` has no `nonce` claim. `userinfo` is the only route that accepts the `aegisid-oidc-access` audience. No other route checks this token.

## Not implemented

- Consent screen. `authorize` does not ask the user to approve the client.
- Discovery document.
- JWKS. Clients cannot verify token signatures yet.
- End-session endpoint.
- Refresh tokens.
- CORS on `/token`. Browser-only apps cannot call it.
- Client admin API. Clients are added with SQL (see [Before you start](#before-you-start)).
- Per-client allowed scopes. Any registered client may request `openid`, `profile` or `email`.
- Personal attributes beyond username and email, such as full name and date of birth. No columns exist for them yet.
- Rate limit on `authorize`. The route does not run `authRateLimit`.
