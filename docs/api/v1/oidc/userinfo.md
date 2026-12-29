# GET|POST /t/:slug/api/v1/oidc/userinfo

Source: `src/worker/oidc/userinfo.ts`. Part of the [OIDC reference](README.md), which covers authentication, client registration, [tokens](README.md#tokens) and [unimplemented features](README.md#not-implemented).

Returns claims about the user in the `access_token`. Both `GET` and `POST` run the same handler. The route is not dev-gated.

**Headers**

- `Authorization: Bearer <access_token>` is required. The scheme is case-insensitive. The header must be `Bearer`, one space, then the token. The token may be at most 4096 characters.
- Only the access token is accepted. An `id_token` has its `aud` set to the `client_id`, so it is rejected with `invalid_token`.

**Request**

- No body. No query parameters are read.

**Response: success**

| Status | Content-Type | Body | Condition |
| --- | --- | --- | --- |
| `200` | `application/json` | JSON object with the claims below | Token valid, `scope` includes `openid`, and the user row exists. |

Claims:

| Claim | Included when | Value |
| --- | --- | --- |
| `sub` | Always | The user id. |
| `preferred_username` | `scope` includes `profile` | The username. |
| `email` | `scope` includes `email` and the user has an email | The email address. |
| `email_verified` | Same as `email` | `true` when `email_verified_at` is set, otherwise `false`. |

The values come from the `users` row at request time. The signed access token supplies `scope`, `sub`, and `client_uuid`. UserInfo checks the names in `scope` against the app's enabled scopes and uses them to decide which claims to return.

**Response: errors**

| Status | `WWW-Authenticate` | Body | Condition |
| --- | --- | --- | --- |
| `400` | None | `{"error": "invalid_request"}` | Slug fails `^[a-z0-9-]{1,63}$`. |
| `401` | `Bearer` | `{"error": "invalid_request"}` | No `Authorization` header. |
| `401` | `Bearer error="invalid_token"` | `{"error": "invalid_token"}` | Header is not `Bearer <token>`; token longer than 4096 characters; no tenant with this slug; bad signature; wrong issuer or audience; expired token; no user row for `sub` or the user is suspended; missing `client_uuid` or no active app with it (a disabled app counts as unknown); or a name in `scope` is not enabled for the app. |
| `403` | `Bearer error="insufficient_scope", scope="openid"` | `{"error": "insufficient_scope"}` | The token `scope` does not include `openid`. Access tokens issued before this change get this response. |
| `500` | None | `{"error": "server_error"}` | Unexpected exception, for example a database error or a bad `JWT_PRIVATE_JWK`. |

Every response, including errors, has `Cache-Control: no-store` and `Pragma: no-cache`.

**Behavior to know**

- The route is not rate limited. It is guarded by the token, and clients share IPs.
- Tokens cannot be revoked before they expire (60 minutes). A deleted user gets `invalid_token` on the next call. A disabled app's access token gets `invalid_token` on the next call, even before it expires.
- Only the claims above are returned. There is no full name, date of birth or other personal attribute yet. Those need new columns and an encryption decision first.
- Clients can verify the token signature with the public keys from the tenant JWKS endpoint (see [JWKS](README.md#jwks)).

**Example**

```sh
curl -i http://localhost:5173/t/acme/api/v1/oidc/userinfo \
  -H 'Authorization: Bearer <access token>'
```

Example response for a token with `scope` `openid profile email` on an app that has all three scopes enabled.

```json
{"sub":"<user id>","preferred_username":"alice","email":"alice@example.com","email_verified":true}
```
