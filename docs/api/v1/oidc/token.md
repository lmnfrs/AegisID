# POST /t/:slug/api/v1/oidc/token

Source: `src/worker/oidc/token.ts`. Part of the [OIDC reference](README.md), which covers authentication, client registration, [tokens](README.md#tokens) and [unimplemented features](README.md#not-implemented).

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
| `access_token` | ES256 JWT, see [Tokens](README.md#tokens). |
| `token_type` | Always `Bearer`. |
| `expires_in` | `3600` seconds. |
| `id_token` | ES256 JWT, see [Tokens](README.md#tokens). |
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
