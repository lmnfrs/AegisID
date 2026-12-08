# 0003. Where OIDC endpoints live

- Status: Accepted
- Date: 2026-11-16

## Context

`wrangler.jsonc` sets `assets.run_worker_first` to `/t/*/api/*`, `/t/*/.well-known/*`, `/healthz` and `/api/v1/dev/*`. Only these paths reach the Worker. Every other path falls through to static assets, and `not_found_handling: "single-page-application"` serves the SPA's `index.html`.

OIDC needs server endpoints: authorization, token, userinfo, JWKS, discovery and end-session. Discovery at `/t/{slug}/.well-known/openid-configuration` is covered by `/t/*/.well-known/*`. If a server endpoint is not covered by `run_worker_first`, the request gets HTML from the SPA with a success status. Clients then fail with confusing parse errors instead of a clear 404.

The authorization endpoint may need to render a login page or redirect to the SPA login route `/t/{slug}/login`. That is an SPA route, so the authorization flow crosses the Worker/SPA boundary.

## Options

- **A. All under `/t/{slug}/api/oidc/*`.** Already covered by `run_worker_first`, so no configuration change is needed. Pros: no config drift, and the discovery document advertises these paths anyway. Cons: less conventional URLs than most OIDC deployments use.
- **B. Conventional paths such as `/t/{slug}/authorize` and `/t/{slug}/token`, each added to `run_worker_first`.** Pros: familiar URLs for clients and operators. Cons: every new endpoint needs a config change, and it is easy to forget one, which produces the silent HTML failure described above.
- **C. A dedicated prefix `/t/{slug}/oidc/*`, added once to `run_worker_first`.** Pros: one routing rule covers all endpoints, and the OIDC surface is clearly separated from the dev and app API. Cons: adds a new prefix and a config change; the SPA login route still sits outside it.

## Decision

Option A. OIDC API endpoints live under `/t/{slug}/api/v1/oidc/*`: `authorize`, `token`, `userinfo` and `jwks`. Discovery lives at `/t/{slug}/.well-known/openid-configuration`. `src/worker/index.ts` mounts API endpoints with `t.route("/api/v1/oidc", oidc)`.

- The existing `/t/*/api/*` and `/t/*/.well-known/*` rules in `run_worker_first` cover these paths.
- An unauthenticated `GET /t/{slug}/api/v1/oidc/authorize` gets a `302` to `/t/{slug}/login?return=<authorize path and query>`.
- The SPA login page accepts a `return` value only if it starts with `/t/{slug}/api/v1/oidc/authorize?`, is at most 2048 characters, and has no control characters or backslashes. After a successful passkey sign-in, the SPA sends the browser to that value with a full page navigation (`window.location.assign`). The target is a Worker route, so the SPA router cannot handle it.
- Discovery and JWKS are public endpoints. Discovery advertises the tenant issuer and supported endpoints/capabilities. End-session is not built; this ADR does not decide its path.

## Open question

Resolved. See Decision.
