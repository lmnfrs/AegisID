# GET /t/:slug/.well-known/openid-configuration

Returns metadata for a known tenant issuer. This endpoint requires no session, client credentials, request body, or query parameters. The request origin must match the configured issuer origin. Preview origins must match the single-label wildcard in the preview configuration.

```sh
curl -i http://localhost:5173/t/demo/.well-known/openid-configuration
```

| Status | JSON response |
| --- | --- |
| 200 | Tenant issuer, authorization, token, UserInfo and [JWKS](jwks.md) URLs, plus [supported options](README.md#discovery). |
| 400 | `{ "error": "Invalid tenant slug" }` |
| 404 | `{ "error": "Unknown issuer" }` or `{ "error": "Unknown tenant" }` |
| 500 | `{ "error": "server_error" }` if metadata or the tenant lookup fails. |

Success responses use `Cache-Control: public, max-age=300` and `Access-Control-Allow-Origin: *`. Errors use `Cache-Control: no-store`.
