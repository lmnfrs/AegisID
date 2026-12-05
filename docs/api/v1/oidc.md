# API reference: OIDC routes

This document describes the HTTP behavior implemented in `src/worker/oidc/` (OIDC routes), mounted at `/t/:slug/api/v1/oidc` by `src/worker/index.ts`. Examples use the local development origin `http://localhost:5173`. Every response is described from the handler code. No other behavior is documented.

This is an authorization code flow with PKCE (`S256`). It is partial and not conformance-tested. It makes no OIDC conformance or AAL2 claim. Design background: [ADR 0008](../../adr/0008-pkce-and-sessions.md).

## Route summary

| Method | Path | Gate | Auth | Purpose |
| --- | --- | --- | --- | --- |
| GET | [`/t/:slug/api/v1/oidc/authorize`](oidc-authorize.md) | Always on | Session cookie | Redirect a signed-in user back to the client with a code |
| POST | [`/t/:slug/api/v1/oidc/token`](oidc-token.md) | Always on | None (PKCE bound) | Exchange a code for an `id_token` and an `access_token` |
| GET or POST | [`/t/:slug/api/v1/oidc/userinfo`](oidc-userinfo.md) | Always on | `Authorization: Bearer` access token | Return the user's claims for a valid access token |

All three routes are registered unconditionally. They are not dev-gated. Other methods on these paths are not registered and get the default `404 Not Found` plain-text response.

## Authentication

- `authorize` reads the session cookie. The cookie is `__Secure-aegis_session` on https and `aegis_session` on http, with `Path=/t/<slug>` (see [login.md](login.md#session-cookie)). The Worker looks up the session by the SHA-256 of the cookie value and by tenant. A session from another tenant does not count. Without a valid session, `authorize` redirects to sign-in.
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
6. To read the user's username and email, call `userinfo` with the `access_token` in the `Authorization: Bearer` header (see [GET|POST userinfo](oidc-userinfo.md)).

The user sees the sign-in page only when there is no session. The Worker sends the browser to `/t/<slug>/login?return=<authorize path and query>`. The login page at `/t/<slug>/login` asks for a passkey. After a successful sign-in, the browser returns to the same authorize request, which then redirects to `redirect_uri`. The Worker has no consent step, so the user is not asked to approve the client.

Node snippet to make the verifier and challenge:

```js
import { createHash, randomBytes } from "node:crypto";

const codeVerifier = randomBytes(32).toString("base64url"); // 43 characters
const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url"); // 43 characters
```

## Endpoints

- [GET /t/:slug/api/v1/oidc/authorize](oidc-authorize.md): start the flow and issue a code for a signed-in user.
- [POST /t/:slug/api/v1/oidc/token](oidc-token.md): exchange a code and `code_verifier` for tokens.
- [GET|POST /t/:slug/api/v1/oidc/userinfo](oidc-userinfo.md): return claims for an access token.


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
