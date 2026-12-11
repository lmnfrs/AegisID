# API reference: OIDC routes

This document describes the HTTP behavior implemented in `src/worker/oidc/` (OIDC routes), mounted at `/t/:slug/api/v1/oidc` by `src/worker/index.ts`. Examples use the local development origin `http://localhost:5173`. Every response is described from the handler code. No other behavior is documented.

This is an authorization code flow with PKCE (`S256`). It is partial and not conformance-tested. It makes no OIDC conformance or AAL2 claim. Design background: [ADR 0008](../../../adr/0008-pkce-and-sessions.md).

## Route summary

| Method | Path | Gate | Auth | Purpose |
| --- | --- | --- | --- | --- |
| GET | [`/t/:slug/api/v1/oidc/authorize`](authorize.md) | Always on | Session cookie | Redirect a signed-in user back to the client with a code |
| POST | [`/t/:slug/api/v1/oidc/token`](token.md) | Always on | None (PKCE bound) | Exchange a code for an `id_token` and an `access_token` |
| GET or POST | [`/t/:slug/api/v1/oidc/userinfo`](userinfo.md) | Always on | `Authorization: Bearer` access token | Return the user's claims for a valid access token |
| GET | `/t/:slug/api/v1/oidc/jwks` | Always on | Public | Return tenant signing keys |
| GET | `/t/:slug/.well-known/openid-configuration` | Always on | Public | Return tenant discovery metadata |

All five routes are registered unconditionally. They are not dev-gated. Other methods on these paths are not registered and get the default `404 Not Found` plain-text response.

## Authentication

- `authorize` reads the session cookie. The cookie is `__Secure-aegis_session` on https and `aegis_session` on http, with `Path=/t/<slug>` (see [login.md](../login/README.md#session-cookie)). The Worker looks up the session by the SHA-256 of the cookie value and by tenant. A session from another tenant does not count. Without a valid session, `authorize` redirects to sign-in.
- `token` has no session or client secret. The code is bound to the PKCE `code_verifier`, the `client_id` and the `redirect_uri`.
- `userinfo` has no session. It reads the access token from the `Authorization` header. Only the access token is accepted, not the `id_token`.
- `token` runs `authRateLimit` (see [ADR 0005](../../../adr/0005-rate-limiting.md)). `authorize` does not run it. `userinfo` does not run it either. It is guarded by the token, and clients share IPs.

## Before you start

- **Issuer.** The issuer is `<origin>/t/<slug>`, for example `http://localhost:5173/t/acme`. The Worker computes the origin from `RP_ORIGIN`.
- **Client registration.** A client must exist in the `oidc_clients` table before `authorize` accepts it. The client is public: there is no secret, and `token` does not read `client_secret`. Each client has exactly one `redirect_uri`. Both `authorize` and `token` compare it as an exact string.
- **Registration.** Use **Admin → Services → Add Service** or the [admin API](../admin/README.md#oidc-apps). Operators can also add a row directly with the `cf` CLI, as described in [ADR 0008](../../../adr/0008-pkce-and-sessions.md#registering-a-client).

  ```sh
  sqlite3 .cloudflare/state/v3/d1/miniflare-D1DatabaseObject/[0-9a-f]*.sqlite "INSERT INTO oidc_clients (tenant_id, client_id, name, redirect_uri, created_at) VALUES ('<tenant uuid>', '<client id>', '<name>', '<redirect uri>', <epoch ms>)"
  ```

  Use the UUID from `tenants.id` for manual inserts. Use HTTPS redirect URIs, with HTTP reserved for loopback development.
- **Allowed scopes.** Each app has an allowlist. The admin API accepts numeric scope IDs at creation. Existing apps and registrations that omit the list default to `openid`, `profile`, and `email`. [Admin API](../admin/README.md#oidc-apps)
- **Discovery.** Fetch `/t/<slug>/.well-known/openid-configuration` from the configured issuer origin. See [Discovery](#discovery) for the advertised metadata.
- **JWKS.** Fetch the advertised `/t/<slug>/api/v1/oidc/jwks` endpoint for public keys used to verify ES256 token signatures.

## Flow

1. Generate a `code_verifier`, its `code_challenge`, and a `state`. Keep the verifier and state in the client session.
2. Redirect the browser to `/t/<slug>/api/v1/oidc/authorize` with `client_id`, `redirect_uri`, `response_type=code`, `scope` (a mask with the `openid` bit set), `state`, `code_challenge` and `code_challenge_method=S256`.
3. When the browser comes back to `redirect_uri`, read `code`, `state` and `iss`. Stop if `state` does not match the saved value. Stop if `iss` is not the expected issuer.
4. From the client backend, POST to `/t/<slug>/api/v1/oidc/token` with `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id` and `code_verifier`.
5. Verify the `id_token` ES256 signature using the discovery `jwks_uri`, then check `aud` (the `client_id`), `iss` and `exp`.
6. To read the user's username and email, call `userinfo` with the `access_token` in the `Authorization: Bearer` header (see [GET|POST userinfo](userinfo.md)).

The user sees the sign-in page only when there is no session. The Worker sends the browser to `/t/<slug>/login?return=<authorize path and query>`. The login page at `/t/<slug>/login` asks for a passkey. After a successful sign-in, the browser returns to the same authorize request, which then redirects to `redirect_uri`. The Worker has no consent step, so the user is not asked to approve the client.

Node snippet to make the verifier and challenge:

```js
import { createHash, randomBytes } from "node:crypto";

const codeVerifier = randomBytes(32).toString("base64url"); // 43 characters
const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url"); // 43 characters
```

## Scope mask

AegisID uses a custom `scope` format on `/authorize`, in the `/token` response, and in access-token claims. Send a 128-bit unsigned mask as lowercase hexadecimal text with no `0x` prefix or leading zeroes. Standard OAuth clients that send space-separated names must adapt to this format.

Each app slot has two bits, starting at bit `2 × slot` from the least significant end. `00` selects no access, `01` selects read, `10` selects write, and `11` selects both. The current scopes support read only. Authorization rejects unassigned, disabled, and write bits with `invalid_scope`. Slot `0` is reserved for `openid` and its read bit is required for sign-in.

`scope=5` requests slots `0` and `1`. For an app registered with `scopeIds: [0, 2]`, that means `openid` and `email`. For an app registered with `[0, 1]`, it means `openid` and `profile`. Read the `scopeSlots` array returned by the [admin API](../admin/README.md#oidc-apps) to build the mask. Token exchange rechecks the app's enabled slots. UserInfo resolves the granted slots using the app UUID in the signed access token.

### Scope data structure

| Table | Fields and keys |
| --- | --- |
| `oidc_clients` | `(tenant_id, client_uuid)` identifies the app. The public `client_id` is unique within its tenant. |
| `oidc_scopes` | `scope_id` is the catalog key. `name` is unique. The current IDs are `0` for `openid`, `1` for `profile`, and `2` for `email`. |
| `oidc_client_scopes` | `(tenant_id, client_uuid, scope_id)` identifies an assignment. `scope_slot` is unique within the app and ranges from `0` to `63`. `enabled` controls whether the app can use it. |

Migration `0011` assigns existing scopes to slots equal to their catalog IDs, preserving their existing masks. New apps assign slot `0` to `openid` and fill the next slots in registration order. Assigned slots keep their meaning for the life of the app. Disable an assignment with `enabled = 0` to keep the slot reserved. Check specific slots since a disabled slot can leave a gap.

## Endpoints

- [GET /t/:slug/api/v1/oidc/authorize](authorize.md): start the flow and issue a code for a signed-in user.
- [POST /t/:slug/api/v1/oidc/token](token.md): exchange a code and `code_verifier` for tokens.
- [GET|POST /t/:slug/api/v1/oidc/userinfo](userinfo.md): return claims for an access token.
- [GET /t/:slug/api/v1/oidc/jwks](jwks.md): return public signing keys.
- [GET /t/:slug/.well-known/openid-configuration](discovery.md): return issuer metadata.

## Discovery

The public discovery endpoint is `/t/:slug/.well-known/openid-configuration`. Its `issuer` is `<origin>/t/<slug>`, derived from configured issuer origin and tenant slug. The request origin must exactly match the configured issuer origin; other origins, including unmatched preview wildcard hosts, receive `404`. Metadata advertises the issuer and existing authorize, token, userinfo and JWKS URLs; `authorization_code`, response type `code`, response mode `query`, subject type `public`, signing algorithm `ES256`, token endpoint auth method `none`, PKCE method `S256`, and supported scope names `openid`, `profile` and `email`. Encode these names using the [scope mask](#scope-mask) when sending requests. Successful responses use `Cache-Control: public, max-age=300`.

Authorization redirects to the registered client include the `iss` response parameter with the tenant issuer.

## JWKS

The public `GET /t/:slug/api/v1/oidc/jwks` endpoint returns public signing keys corresponding to the configured ES256 signing key. Clients can use them to verify token signatures.


## Tokens

Both tokens are ES256 JWTs signed with the key in `JWT_PRIVATE_JWK`. The header is `{"alg": "ES256", "typ": "JWT", "kid": "<kid>"}`, where `kid` is the `kid` field of `JWT_PRIVATE_JWK`. Both tokens expire 3600 seconds (60 minutes) after issue. There is no refresh token.

**`id_token` claims**

| Claim | Value |
| --- | --- |
| `iss` | `<origin>/t/<slug>` |
| `aud` | The `client_id` of the code |
| `sub` | The user id |
| `preferred_username` | The username when `profile` is granted |
| `iat` | Issue time, seconds since epoch |
| `exp` | `iat` + 3600 |
| `jti` | Random UUID |

**`access_token` claims**

| Claim | Value |
| --- | --- |
| `iss`, `sub`, `preferred_username`, `iat`, `exp`, `jti` | Same as the `id_token`, including the `profile` requirement for `preferred_username` |
| `aud` | `aegisid-oidc-access` |
| `scope` | The granted hexadecimal mask as text, interpreted using the app's slots. |
| `client_id` | The `client_id` the code was issued to. |
| `client_uuid` | The stable UUID of the app that received the grant. |

`userinfo` is the only route that accepts the `aegisid-oidc-access` audience. No other route checks this token.

## Not implemented

- Consent screen. `authorize` does not ask the user to approve the client.
- End-session endpoint.
- Refresh tokens.
- CORS on `/token`. Browser-only apps cannot call it.
- Editing and deleting clients through the admin API.
- Personal attributes beyond username and email, such as full name and date of birth. No columns exist for them yet.
- Rate limit on `authorize`. The route does not run `authRateLimit`.
