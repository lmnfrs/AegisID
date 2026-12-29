# GET /t/:slug/api/v1/oidc/authorize

Source: `src/worker/oidc/authorize.ts`. Part of the [OIDC reference](README.md), which covers authentication, client registration, [tokens](README.md#tokens) and [unimplemented features](README.md#not-implemented).

Starts the flow for a signed-in user. Parameters are read from the query string. The Worker checks them in the order below, and the first failed check decides the response.

**Query parameters**

| Name | Required | Rules |
| --- | --- | --- |
| `client_id` | Yes | Must be an `active` row in `oidc_clients` for this tenant. A disabled app counts as unknown. Must appear once. |
| `redirect_uri` | Yes | Must equal the registered `redirect_uri` exactly. Must appear once. |
| `response_type` | Yes | Must be `code`. |
| `scope` | Yes | Space-separated, case-sensitive [scope names](README.md#scopes), at most 512 characters. Must include `openid`. Unsupported names such as `offline_access` are ignored. Duplicates are removed. Every supported name must be enabled for the client. Masks are no longer accepted. |
| `state` | No | At most 512 characters. Must appear once. Echoed back when valid. |
| `nonce` | Unsupported | The Worker ignores this query parameter. Clients should omit it. |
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
| 3 | `400` | `text/plain` | `Invalid client or redirect_uri` | `client_id` or `redirect_uri` missing or repeated; no active `oidc_clients` row for this tenant and `client_id` (a disabled app has no active row); or `redirect_uri` differs from the registered value. **No redirect is sent.** |
| 4 | `302` | Location | `redirect_uri` with `error=unsupported_response_type` | `response_type` is not exactly `code`. |
| 5 | `302` | Location | `redirect_uri` with `error=invalid_scope` | `scope` missing, repeated, malformed, or longer than 512 characters; lacks `openid`; or names a supported scope that is not enabled for the client. A value such as `15` fails here because masks are no longer accepted. |
| 6 | `302` | Location | `redirect_uri` with `error=invalid_request` | `code_challenge_method` is not `S256`, or missing, or repeated. |
| 7 | `302` | Location | `redirect_uri` with `error=invalid_request` | `code_challenge` missing, repeated, or not 43 base64url characters. |
| 8 | `302` | Location | `redirect_uri` with `error=invalid_request` | `state` repeated or longer than 512 characters. `state` is not echoed. |
| 9 | `302` | Location | `/t/<slug>/login?return=<encoded path and query>` | No valid session for this tenant, including a session of a suspended user. No code is created. |
| 10 | `302` | Location | `redirect_uri` with `code`, `state` and `iss` | Success. `Cache-Control: no-store` is set. |
| 11 | `500` | `text/plain` | `Server error` | Any exception in the lookup or insert (for example a database error). |

Error redirects (steps 4 to 8) set `error`, `error_description` with a short English message, and `iss` on `redirect_uri`. `state` is set only when it is valid. The parameters are added to the query string of `redirect_uri`.

The `iss` value is the issuer, `<origin>/t/<slug>`.

Behavior to know:

- Steps 1, 2 and 3 never redirect. Until `client_id` and `redirect_uri` match a registered client, the Worker does not send the browser to `redirect_uri`.
- A disabled app fails step 3 with the same response as an unknown app. Unused authorization codes for the app are deleted when it is disabled, so they cannot be exchanged either (see [POST /token](token.md)).
- Checks 4 to 8 run before the session check, so a request with bad parameters gets an error redirect and never reaches sign-in.
- The code is 32 random bytes encoded as base64url. Only its SHA-256 is stored, in `auth_codes`, with the `client_id`, `redirect_uri`, `code_challenge`, `scope` and user id. The code expires 60 seconds after creation and is single use (see [POST /token](token.md)).
- Expired rows in `auth_codes` are deleted when a new code is created.
- The code stores the granted names in the order `openid`, `profile`, `email`. `/token` rechecks the allowlist before returning them as `scope`.

**Request parameters example**

```sh
curl -i 'http://localhost:5173/t/acme/api/v1/oidc/authorize?client_id=<client id>&redirect_uri=http%3A%2F%2Flocalhost%3A5174%2Fcallback&response_type=code&scope=openid&state=<state>&code_challenge=<code challenge>&code_challenge_method=S256' \
  -b 'aegis_session=<session cookie value>'
```

A successful response is a `302` with a `Location` such as `http://localhost:5174/callback?code=<code>&state=<state>&iss=http%3A%2F%2Flocalhost%3A5173%2Ft%2Facme`.
