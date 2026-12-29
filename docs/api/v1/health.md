# API reference: health routes

This document describes the HTTP behavior implemented in `src/worker/index.ts` (health routes). Examples use the local development origin `http://localhost:5173`. Every response body is described from the handler code. No other behavior is documented.

## Route summary

| Method | Path | Gate | Auth | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/healthz` | Always on | None | Worker liveness text |
| GET | `/t/:slug/api/v1/health` | Always on | None | Tenant health JSON |

## Authentication

The health routes are registered unconditionally and perform no authentication. The tenant health route does not check that the tenant exists.

---

### GET /healthz

Worker liveness check. Registered on the root application, outside the tenant sub-app.

**Request**

- No body, no query parameters, no required headers.

**Response**

| Status | Content-Type | Body | Condition |
| --- | --- | --- | --- |
| `200` | `text/plain` (set by Hono `c.text`) | `ok` | Always, for a `GET` request that reaches the Worker |

Other methods on this path are not registered (`app.get` only). They fall through to the default not-found response, `404` with body `404 Not Found`.

**Example**

```sh
curl -i http://localhost:5173/healthz
```

Expected output body: `ok`

---

### GET /t/:slug/api/v1/health

Tenant-scoped health check. Registered on the `/t/:slug` sub-app.

**Path parameters**

| Name | Type | Description |
| --- | --- | --- |
| `slug` | string | Tenant slug, read as `c.req.param("slug")`. The handler does not validate its format and does not look it up. |

**Request**

- No body, no query parameters, no required headers.

**Response**

| Status | Content-Type | Body | Condition |
| --- | --- | --- | --- |
| `200` | `application/json` | `{ "ok": true, "tenant": "<slug>" }` | Always, for a `GET` request that reaches the Worker |

Fields:

| Field | Type | Value |
| --- | --- | --- |
| `ok` | boolean | Always `true` |
| `tenant` | string | The `slug` path parameter, echoed as received by the router |

Other methods on this path are not registered. They fall through to the default not-found response, `404` with body `404 Not Found`.

**Side effects:** none.

**Example**

```sh
curl -i http://localhost:5173/t/acme/api/v1/health
```

Expected body:

```json
{"ok":true,"tenant":"acme"}
```
