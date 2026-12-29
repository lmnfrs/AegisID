# API reference: dev email route

> **Development only.** These endpoints have no authentication. They are mounted only when `showDev` is true in `src/worker/index.ts`. Never enable them on a public deployment.

This document describes the HTTP behavior implemented in `src/worker/dev/email.ts` (email test route, dev only) and its dev-only mount in `src/worker/index.ts`. Examples use the local development origin `http://localhost:5173`. Every response body is described from the handler code. No other behavior is documented.

## Route summary

| Method | Path | Gate | Auth | Purpose |
| --- | --- | --- | --- | --- |
| POST | `/t/:slug/api/v1/email/test` | **DEV-ONLY** | **None** | Sends a welcome test email |

## Dev gate

`src/worker/index.ts` computes:

```ts
const showDev =
  import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV === "true";
```

The email route is mounted only when `showDev` is true:

```ts
if (showDev) t.route("/api/v1/email", devEmail);
```

When `showDev` is false, a request to `/t/:slug/api/v1/email/test` does not reach `devEmail`. The Worker's default not-found handler responds with status `404` and the plain-text body `404 Not Found`.

## Authentication

**The email route has no authentication.** The handler in `src/worker/dev/email.ts` contains this comment:

```
// TODO: Require authenticated admin access.
// Do not expose this endpoint publicly.
```

No auth middleware, rate limiter, or access check is applied to the email route in the code.


---

## Dev-only email route

**DEV-ONLY. NO AUTHENTICATION.** This route is mounted only when `import.meta.env.DEV` is true or `VITE_SHOW_DEV` equals `"true"`. It must not be exposed on a deployment that does not intend to serve it.

### POST /t/:slug/api/v1/email/test

Sends one fixed welcome message to the address given in the request body. The message is sent through the `EMAIL` `bindings.sendEmail` binding.

**Path parameters**

| Name | Type | Validation |
| --- | --- | --- |
| `slug` | string | Must match `^[a-z0-9-]{1,63}$`. Checked before the body is read. Otherwise `400`. |

**Request headers**

- `Content-Type: application/json` is recommended. The handler reads the body with `c.req.json()` and does not check the `Content-Type` header.

**Request body (JSON object)**

| Field | Type | Required | Validation as coded |
| --- | --- | --- | --- |
| `to` | string | Yes (effectively) | Read as a string only. Non-string values are treated as an empty string. The value is trimmed with `String.prototype.trim()`. It must be at most 254 characters (checked with `.length` after trimming). It must match the regular expression below. Otherwise `400`. |
| `name` | string | No | If not a string, treated as an empty string. Every character not in the allowlist is removed. The result is trimmed, truncated to 64 characters with `.slice(0, 64)`, and replaced with `AegisID` if empty. |

Regular expression applied to `to`:

```
^[^\s@,;<>()[\]\\":]+@[^\s@,;<>()[\]\\":]+\.[^\s@,;<>()[\]\\":]+$
```

In words: exactly one `@`, a non-empty local part and domain without whitespace, `@`, `,`, `;`, `<`, `>`, `(`, `)`, `[`, `]`, `\`, `"`, or `:`, and a domain that contains a `.` with non-empty text on both sides of it. Display names, lists, and quoted forms are rejected.

Allowlist applied to `name`: Unicode letters (`\p{L}`), Unicode digits (`\p{N}`), space, `.`, `'`, `_`, `-`. Any other character is removed before trimming and truncation.

The sender address is fixed. The `From` header is built as:

```
<name> <aegis@lmnfrs.org>
```

If the body is not valid JSON, the handler treats the body as `{}`. That leads to `to` being empty and a `400` response.

**Fixed message content**

| Field | Value |
| --- | --- |
| Subject | `Welcome to <slug>!` (the validated path slug) |
| HTML body | `<h1>Welcome!</h1><p>Thanks for signing up.</p>` |
| Text body | `Welcome! Thanks for signing up.` |

The request body cannot change the subject, HTML body, or text body.

**Responses**

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{ "ok": true, "messageId": "<id>" }` | `c.env.EMAIL.send(...)` resolved. `messageId` is copied from the send result. If the result has no `messageId`, the field is omitted from the JSON. |
| `400` | `{ "ok": false, "error": "Invalid tenant slug" }` | The `slug` path parameter does not match `^[a-z0-9-]{1,63}$`. Checked first. |
| `400` | `{ "ok": false, "error": "A single valid recipient 'to' is required" }` | `to` is missing, not a string, empty after trimming, longer than 254 characters, or fails the regular expression. |
| `500` | `{ "ok": false, "error": "Email sending failed: <detail>" }` | `c.env.EMAIL.send(...)` threw. `<detail>` is `error.message` when the thrown value is an `Error`, otherwise `String(error)`. The error is also logged with `console.error`. |
| `500` | `Internal Server Error` (plain text, Hono default) | The body is JSON `null`. The handler then reads a property of `null` outside the `try` block, which throws. No custom error handler is registered in `src/worker/index.ts`. |

Status codes not listed above are not produced by this handler.

**Side effects**

- Each request that passes validation calls `c.env.EMAIL.send(...)` once. This sends a real email to `to`.
- The `EMAIL` binding is declared in `cloudflare.config.ts` as `bindings.sendEmail` with `dev: { remote: true }`, in both the production and `ctx.isPreview` branches. The send therefore goes to the remote binding, not a local stub, in both local development and deployed environments.
- No database writes. No rate limiting is applied in this handler.

**Examples**

Successful send:

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/email/test \
  -H 'Content-Type: application/json' \
  -d '{"to":"user@example.com","name":"Support Team"}'
```

Response body shape (`messageId` value depends on the provider):

```json
{"ok":true,"messageId":"<id>"}
```

Invalid recipient (`400`):

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/email/test \
  -H 'Content-Type: application/json' \
  -d '{"to":"not-an-address"}'
```

```json
{"ok":false,"error":"A single valid recipient 'to' is required"}
```

Invalid slug (`400`):

```sh
curl -i -X POST http://localhost:5173/t/Acme_Corp/api/v1/email/test \
  -H 'Content-Type: application/json' \
  -d '{"to":"user@example.com"}'
```

```json
{"ok":false,"error":"Invalid tenant slug"}
```

Route not mounted (gate off), for reference:

```
404 Not Found
```
