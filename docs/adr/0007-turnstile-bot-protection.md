# 0007. Turnstile bot protection on public auth routes

- Status: Accepted
- Date: 2026-11-29

## Context

ADR 0005 limits `register/options` and `login/options` per tenant and IP, but a botnet with many IPs is not stopped by that. Recovery (ADR 0006) and passkey registration are also public entry points that can be driven by scripts: they can send mail, fill D1 and scan accounts. A bot-friction check that does not depend on the client IP is needed on these routes.

## Decision

- Use Cloudflare Turnstile in managed mode. The widget runs in the browser and its site key is public. The server verifies each token with `requireTurnstile(action)` in `src/worker/lib/turnstile.ts`.
- Applied after `authRateLimit` and before the handler on:
  - `POST /recover/request` (action `recover_request`)
  - `POST /recover` (action `recover`)
  - `POST /email/verify` (action `email_verify`)
  - `POST register/options` and `POST login/options` under `/t/:slug/api/v1/dev/auth` (actions `passkey_register` and `passkey_login`). These routes are dev-only today.
- The browser sends the token in the request header `cf-turnstile-response`.
- The server calls `https://challenges.cloudflare.com/turnstile/v0/siteverify` with the secret, the token and `cf-connecting-ip` as `remoteip`. The call has a 10 second timeout. The request is accepted only if `success` is `true`, `action` equals the route's action, and `hostname` is allowed.
- Allowed hostnames come from the var `TURNSTILE_HOSTNAMES` (comma separated). An entry is either an exact hostname or `*.<suffix>`, which matches exactly one DNS label before the suffix. Production is `aegis.lmnfrs.org`. Previews use `*.aegis.lmnfrs.org`, set in the `ctx.isPreview` branch because previews do not inherit top-level vars. `localhost` appears only in the gitignored `.dev.vars` and the example file, never in production vars.
- The secret `TURNSTILE_SECRET` is set with `cf workers secrets update` in production and previews, or in the gitignored `.dev.vars` locally. It is never written to a committed file or logged.
- Fails closed. A missing token, missing secret, missing hostname list, network error, timeout, non-2xx or non-JSON answer, or any failed check returns `403 {"ok": false, "error": "Verification failed"}`.

## Consequences

- Turnstile is bot friction on top of `authRateLimit` (ADR 0005). It is not authentication and does not identify a user. The limit and the single-use challenges and recovery tokens still do the real work.
- Tokens are single use. Each request needs a fresh token from the widget, so the frontend must re-run the widget after every attempt.
- The email verification page cannot complete `POST /email/verify` until the widget returns a token. Link scanners and auto-verify tools that do not run the widget will not verify the address. A user who opens the link in such a tool must complete the page in a browser.
- The Turnstile widget's allowed domains must include `aegis.lmnfrs.org`, the `*.aegis.lmnfrs.org` preview hosts, and `localhost` for local work.
- A Cloudflare siteverify outage fails closed. Recovery, email verification and the passkey routes then reject every request until siteverify recovers. This is a deliberate availability cost.
- Dev routes are mounted only in dev, but the routes listed above still require a valid token there.
- The check is per request and has no state, so a replayed token is rejected by Turnstile itself, not by this server.
- This ADR does not claim AAL2 compliance or OIDC conformance.
