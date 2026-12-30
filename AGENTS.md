# AGENTS.md

## Project

AegisID: self-hosted, multi-tenant OIDC identity provider with passkey-only login (WebAuthn/FIDO2). Early development.

- Implemented: Worker `/healthz` and `/t/:slug/api/v1/health`; public home page at `/`.
- Dev-only tooling under `/dev`: tenants and users lists, passkey test on D1, token issue and verify, email test. Not for production.
- `docs/adr/` holds architecture decision records; index in `docs/README.md`.
- `openspec/` holds the repository's OpenSpec specifications (`openspec/specs/<capability>/spec.md`), configuration (`openspec/config.yaml`), and the Business Rule – User Story – Acceptance Criteria traceability matrix (`openspec/traceability-matrix.md`). Project-scoped OpenSpec skills are committed for Antigravity, Codex, and Claude Code (`.agents/skills/`, `.claude/skills/`).
- The scope spec is `information_en.md`, which is NOT in the repo (a copy lives outside it). The design targets NIST SP 800-63B-4 AAL2. Never write code, docs or comments that claim AAL2 compliance or OIDC conformance. License is AGPL-3.0.

## Specifications (OpenSpec)

- Authoritative behavior specs live in `openspec/specs/<capability>/spec.md`, written in English and reconciled to the actual codebase and accepted ADRs (`Implemented`, `Partial`, or `Planned`).
- Before changing behavior or adding features, read the affected capability specs and `openspec/traceability-matrix.md`, then use the OpenSpec workflow (`openspec-propose` → review → `openspec-apply-change` → `openspec-archive-change`).
- Keep `openspec/traceability-matrix.md` synchronized whenever a change adds, updates, or implements any `BR-*`, `US-*`, or `AC-*` item, and run `openspec validate --all --strict` before committing.

## Commands

Package manager is pnpm (version pinned in `packageManager`).

- `pnpm dev`: Vite dev server at http://localhost:5173 with the Worker running inside it via `@cloudflare/vite-plugin`. Use this for daily work, not `cf dev`.
- `pnpm build`: `cf workers types`, `tsc -b`, then `vite build`. This is the only type-check; there are no `types`/`typecheck` scripts.
- `pnpm lint`: Oxlint (config in `.oxlintrc.json`).
- `pnpm cf-typegen`: `cf workers types`, regenerates `.cloudflare/types/index.d.ts` (gitignored; `pnpm build` runs it first). Rerun after changing bindings or vars, or before editor type-checking on a fresh clone.
- `pnpm preview` / `pnpm deploy`: `cf dev` / `cf deploy` (both build the project themselves).
- No test runner is configured yet.
- Local config: copy `.dev.vars.example` to `.dev.vars` (gitignored) before first use.
- Local D1: `pnpm exec cf d1 migrations apply 6b492111-7b13-44a4-b4fa-7ee471ae7686 --local` applies `migrations/` to the local database used by `pnpm dev`.
- If `pnpm install` reports `ERR_PNPM_IGNORED_BUILDS`, run `pnpm approve-builds` and allow `esbuild` and `workerd` (`pnpm-workspace.yaml` already sets `allowBuilds`).

## Architecture

One Cloudflare Worker serves one origin; tenancy is path-based: issuer is `https://<host>/t/{slug}`.

- `src/worker/index.ts`: Hono app (Worker entry, set as `entrypoint` in `cloudflare.config.ts`). Tenant routes hang off `new Hono().basePath("/t/:slug")` and are mounted on the root app.
- Daily job: `src/worker/index.ts` exports a `scheduled` handler that runs `clearOldRequestDetails` (`src/worker/scheduled.ts`). Its cron trigger is in `cloudflare.config.ts` for production only. It clears audit IP addresses and user agents after 90 days; events are kept (`docs/adr/0013-audit-request-details.md`).
- Dev routes are mounted only when `showDev` (`import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV === "true"`). They have NO auth:
  - `/t/:slug/api/v1/email/*`: `src/worker/dev/email.ts`
  - `/t/:slug/api/v1/dev/auth/*`: `src/worker/dev/webauthn.ts`
  - `/api/v1/dev/tenants[/:slug/users]`: `src/worker/dev/tenants.ts`
  - `/api/v1/dev/token[/verify]`: `src/worker/dev/token.ts`
- Access tokens: ES256 JWTs from `src/worker/lib/jwt.ts`, 60 minutes, signed with the private JWK in secret `JWT_PRIVATE_JWK` (`node scripts/gen-jwt-key.mjs`). `aegisid-dashboard` tokens come only from dev routes (`/api/v1/dev/token`, dev `login/verify`); no production route accepts them. `requireToken` (`src/worker/lib/auth.ts`) guards the two recovery passkey routes (`POST /recover/passkey/options` and `/verify`), which accept only `RECOVERY_AUDIENCE` with scope `register_passkey`. Only `userinfo` (`src/worker/oidc/userinfo.ts`) accepts the OIDC access audience. See `docs/adr/0004-access-token-signing.md`.
- Rate limiting: `authRateLimit` in `src/worker/lib/ratelimit.ts` (binding `AUTH_LIMITER`, 10/min per tenant + IP, fails open) guards the POST, PUT, PATCH and DELETE routes that sign in, enroll, recover, exchange tokens or change sensitive data. Exceptions: `POST /login/logout`, the dev routes other than `register/options` and `login/options`, and all GET routes. `userinfo` is not limited either. The tenant-neutral `/api/v1/login/{options,verify}` have no tenant, so they are keyed by IP alone. Apply it to any new public auth route. See `docs/adr/0005-rate-limiting.md`.
- Turnstile: `requireTurnstile(action)` in `src/worker/lib/turnstile.ts` verifies the `cf-turnstile-response` header server side (secret `TURNSTILE_SECRET`, var `TURNSTILE_HOSTNAMES`). It runs after `authRateLimit` on `POST /enroll/start`, the recovery routes (`/recover/request`, `/recover`, `/recover/assisted`, `/recover/assisted/request`, `/recover/passkey/options`, `/recover/passkey/verify`), `POST /email/verify`, and the dev `register/options` and `login/options`. Tenant and tenant-neutral login do not use it. Apply it to any new public auth route; see `docs/adr/0007-turnstile-bot-protection.md`.
- Tenant-neutral sign-in: `/api/v1/login/{options,verify}` (`src/worker/login/neutral.ts`, always on, outside `/t/:slug`) lets a passkey pick its tenant. The account is found by credential ID AND user handle together, never by credential ID alone. It uses `login_challenges` (migration `0019_login_challenges.sql`), the checks shared with the tenant login in `src/worker/login/shared.ts`, and `authRateLimit` (keyed by IP only; no Turnstile, as for tenant login). Every refusal is one generic 400, except 403 `ACCOUNT_DISABLED` after a valid assertion. See `docs/adr/0014-tenant-neutral-sign-in.md`.
- Production login and OIDC: `/t/:slug/api/v1/login/{options,verify,logout}` (`src/worker/login/index.ts`) set and clear the cookie session (`src/worker/lib/session.ts`). The cookie is scoped to `Path=/t/<slug>`, so each tenant has its own. Signed-in user routes are under the `dash` router (`/t/:slug/api/v1/dash`, `src/worker/dash/index.ts`), guarded by `requireSession`; new cookie-session routes must be added under `dash` so the guard applies. Admin routes go under the `admin` router (`/t/:slug/api/v1/admin`, `src/worker/admin/index.ts`), which applies `requireSession` then `requireAdmin`. The role is `users.role`, read per request in `getSession`. `/t/:slug/api/v1/oidc/{authorize,token,userinfo}` (`src/worker/oidc/`, userinfo in `src/worker/oidc/userinfo.ts`) is an authorization code flow with PKCE, plus a userinfo endpoint. It is partial and not conformance-tested. Apply `authRateLimit` and `requireTurnstile` to new public auth routes. See `docs/adr/0003-oidc-endpoint-paths.md` and `docs/adr/0008-pkce-and-sessions.md`. Passkey add/rename/revoke live in `src/worker/dash/passkeys.ts`; adding needs step-up: `src/worker/dash/stepup.ts` opens a 5 minute window on the session and sensitive dash routes add `requireStepUp` from `src/worker/lib/stepup.ts` after `authRateLimit` (see `docs/api/v1/dash/stepup.md`) (`docs/adr/0009-passkey-management.md`).
- Enrollment: `/t/:slug/api/v1/enroll/*` (`src/worker/enroll/index.ts`) turns an admin invitation (`src/worker/admin/enrollment.ts`) into a passkey and TOTP. The admin can also invite up to 50 users at once with `POST /admin/users/invitations`. Pending factors stay in `enrollment_invitations` until `complete` commits them in one batch. Only `start` uses Turnstile; the other steps need the transaction token it issues. See `docs/adr/0010-enrollment-invitations.md`.
- Assisted recovery: a signed-out user can ask for one at `/t/:slug/api/v1/recover/assisted/request` (`src/worker/recover/index.ts`). It sends no email and grants nothing; the open request is stored in `recovery_requests` (migration `0020`). Admins list open requests at `GET /admin/recovery-requests` and close one with `POST /admin/recovery-requests/:id/dismiss` (`src/worker/admin/recoveries.ts`), which records `recovery_request_dismissed`. An admin issues a 15-minute link from a request or directly (`src/worker/admin/recoveries.ts`, step-up); the user exchanges it at `/t/:slug/api/v1/recover/assisted` (`src/worker/recover/index.ts`) without TOTP, and completion removes TOTP. See `docs/adr/0011-assisted-recovery.md` and `docs/adr/0015-assisted-recovery-requests.md`.
- Types: use the global `Env` from generated `.cloudflare/types/index.d.ts`. There is no hand-written Bindings type.
- `src/web/`: React SPA built by Vite, served as static assets.
- `docs-site/`: VitePress site that publishes `docs/` at `docs.lmnfrs.org` from its own static-only Worker (`aegisid-docs`). Its build fails on dead links, so run `pnpm build` there after changing `docs/`. `README.md` files become folder index pages. Never host it under `aegis.lmnfrs.org`: passkeys are bound to that domain.
- Routing split lives in `cloudflare.config.ts` `worker.assets`: `runWorkerFirst` lists the paths the Worker must answer (`/t/*/api/*`, `/t/*/.well-known/*`, `/healthz`, `/api/v1/login/*`, `/api/v1/dev/*`); everything else falls to static assets, and `notFoundHandling: "single-page-application"` returns the SPA for unknown paths (`/login`, the tenant-neutral sign-in page; `/t/{slug}/login`, `/t/{slug}/enroll`, `/t/{slug}/recovery`, `/t/{slug}/dash/*`; every tenant page lives under `/t/{slug}/`). A new Worker-handled route must be added to `runWorkerFirst` or the SPA will swallow it.
- SPA: react-router-dom v7 `BrowserRouter` in `src/web/App.tsx`. `/` (Home) is public. Its one **Sign in** button goes to `/login` (`src/web/pages/NeutralLogin.tsx`, tenant-neutral, calls `/api/v1/login/{options,verify}`). Home lists the organizations remembered in this browser, and links to no fixed tenant. All dev pages are children of the dev-gated `/dev` route, rendered in `DevLayout`'s `<Outlet />`, and each is lazy-loaded with `React.lazy`. The route, nav, and index entries come from `src/web/pages/dev/devPages.ts`. Internal links use `<Link>`/`<NavLink>`, never `<a href>`. Sign-in (`usePasskeyAuth`) calls the production `/t/:slug/api/v1/login` routes, or `/api/v1/login` on `/login`. Enrollment (`src/web/pages/Enrollment.tsx`) calls `/t/:slug/api/v1/enroll` through `src/web/lib/enrollment.ts`.
- UI: shared components live in `src/web/components/ui.tsx`; import them in one statement from `'../components/ui'`.
- `DataTable` lives in its own module `src/web/components/DataTable.tsx`. Keep it out of `ui.tsx`, and import it only from lazy-loaded pages so DataTables never lands in the main bundle.
- WebAuthn config: `RP_NAME`/`RP_ID`/`RP_ORIGIN` in `cloudflare.config.ts` `env` (production branch) and its `ctx.isPreview` branch. Previews run on `<branch>.aegis.lmnfrs.org`; their `RP_ORIGIN` is `https://*.aegis.lmnfrs.org`, which `expectedOrigin()` in `src/worker/lib/origin.ts` resolves per request to exactly one DNS label. Locally, `.dev.vars` overrides `vars`.
- Database: Cloudflare D1 is bound as `DB`; migrations live in `migrations/`. Schema starts in `migrations/0001_init.sql` (tenants, users, credentials, webauthn_challenges); later files add recovery, OIDC and `users.role` (`user` or `admin`, default `user`, read on the server only).
  - tenants, users and webauthn_challenges use UUID TEXT ids. credentials are keyed by `(tenant_id, id)`, where `id` is the WebAuthn credential ID.
  - `tenants.slug` and `users.username` (unique per tenant) are unique columns, not keys. Tenant-scoped child rows carry `tenant_id`.
  - Challenges are single-use via `DELETE ... RETURNING`. Tenant-neutral challenges live in `login_challenges` (`id`, `challenge`, `expires_at`), which has no `tenant_id` by design. SQL only through `prepare().bind()`.

## Gotchas

- `tsconfig.app.json` covers `src/web` only (`lib: DOM`, `types: ["vite/client"]`). `tsconfig.worker.json` covers `src/worker` and `.cloudflare/types/index.d.ts`. `pnpm build` checks both.
- `erasableSyntaxOnly` and `verbatimModuleSyntax` are on: no enums/namespaces/parameter properties; use `import type` for types.
- The `ctx.isPreview` branch of `cloudflare.config.ts` does not inherit from the production branch: repeat every binding and var there. Previews share the production D1 database, so preview code and migrations affect live data.
- Never edit a migration that has been applied anywhere; add a new numbered one.
- The tenant-neutral lookup (`findCredentialByHandle`) must match BOTH the credential ID and the `userHandle`. A credential ID alone is not unique across tenants, so never drop the handle from that query.
- Every `INSERT INTO activity_events` must store request details with `requestDetails(c)` (`src/worker/lib/request-details.ts`), so each audit event records its IP address and user agent (ADR 0013).
- `RP_ID` is effectively permanent: changing it invalidates every registered passkey.
- Dev routes have no auth: never build or deploy with `VITE_SHOW_DEV=true` on a public origin.
- Session routes need `Content-Type: application/json` on every non-GET request (`requireSession` returns 415 otherwise). This is the CSRF guard for cookie routes.
- Any new route that reads a user outside `requireSession` must require `users.status = 'active'`. See [ADR 0012](docs/adr/0012-suspension-and-roles.md).
- New Worker paths outside `runWorkerFirst` get swallowed by the SPA fallback. Future OIDC endpoints must be covered too; see `docs/adr/0003-oidc-endpoint-paths.md`.
- React StrictMode (`src/web/main.tsx`) double-runs effects in dev, so pages must not fetch from D1 on mount. Dev pages load tenants on user action via the cache in `src/web/lib/tenants.ts`.
- `DataTable.use(DT)` needs an inline oxlint `rules-of-hooks` disable (false positive: `use` is not a React hook).
- Security-sensitive areas (auth, OIDC, crypto, database access, migrations) need maintainer review. Secrets use `cf workers secrets update` or the gitignored `.dev.vars`; never commit them.
- Commits are SSH-signed via Secretive. If signing fails with "No private key found", set `SSH_AUTH_SOCK` to the Secretive socket for that command.
