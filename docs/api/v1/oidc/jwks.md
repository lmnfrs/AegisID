# GET /t/:slug/api/v1/oidc/jwks

Returns the public signing key for a known tenant. This endpoint requires no session, client credentials, request body, or query parameters.

```sh
curl -i http://localhost:5173/t/demo/api/v1/oidc/jwks
```

| Status | JSON response |
| --- | --- |
| 200 | `{ "keys": [{ "kty": "EC", "crv": "P-256", "x": "<coordinate>", "y": "<coordinate>", "kid": "<key ID>", "alg": "ES256", "use": "sig" }] }` |
| 400 | `{ "error": "Invalid tenant slug" }` |
| 404 | `{ "error": "Unknown tenant" }` |
| 500 | `{ "error": "server_error" }` if the key or tenant lookup fails. |

Match the JWT header's `kid` to a key before verifying the signature. The response includes only public key fields. Success responses use `Cache-Control: public, max-age=300` and `Access-Control-Allow-Origin: *`. Errors use `Cache-Control: no-store`.
