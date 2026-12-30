# AegisID

A self-hosted, multi-tenant OpenID Connect identity provider with passkey-only login (WebAuthn/FIDO2).

> **Early development. Not production-ready. Not security-audited.**
> Do not use it to protect real accounts.

## Features

Built and working today:

- Passkey-only sign-in per tenant at `/t/{slug}/login`, and tenant-neutral sign-in at `/login`, where the passkey picks the tenant.
- Admin invitations. Users enroll a passkey and a TOTP authenticator app.
- Self-service recovery with an email link plus a TOTP code, and admin-assisted recovery. Locked-out users can request help, and an admin decides whether to issue a link.
- Step-up: a 5-minute re-check before sensitive changes.
- Signed-in users manage their passkeys, TOTP, recovery email and activity log.
- Admin user management: create, invite, suspend and reactivate, roles, and bulk status.
- OIDC app management: register, edit, enable and disable, bulk status, and a scope allowlist.
- OIDC authorization code flow with PKCE (S256), token, userinfo, discovery and JWKS. Partial, and not conformance-tested.
- Tenant audit log. IP addresses and user agents are cleared after 90 days by a daily job; the events are kept.
- Tenant contact details.
- The home page lists the organizations this browser has signed in to.

Not built yet:

- App-initiated logout. Apps cannot send users to AegisID to sign out.
- Client secrets. Only public PKCE clients are supported.
- `nonce`. The ID token omits it.
- Bulk invitations. Bulk status changes exist; bulk invitations do not.
- Tenant-neutral recovery. `/login` asks users to open their organization's own sign-in link.
- Automated tests. The repository has no test runner or test files.

For the full API, see [docs/README.md](docs/README.md). The documentation website is at [docs.lmnfrs.org](https://docs.lmnfrs.org).

### Compliance

The design targets NIST SP 800-63B-4 AAL2 (an assurance level for multi-factor authentication). AegisID does **not** claim AAL2 compliance, certification or OIDC conformance. Using passkeys alone does not make a system compliant.

## Tech stack

Only what the code uses today:

- [Cloudflare Workers](https://developers.cloudflare.com/workers/): runs the server code, and serves the static SPA assets
- [Hono](https://hono.dev) 5: web framework for the Worker routes
- [React](https://react.dev) 19 and [react-router-dom](https://reactrouter.com) 7: single-page app, built with [Vite](https://vite.dev) 8 and the Cloudflare Vite plugin
- [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite): database, bound as `DB`
- [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/): bound as `EMAIL`
- [SimpleWebAuthn](https://simplewebauthn.dev) (`@simplewebauthn/server` and `@simplewebauthn/browser`, v14): passkey registration and sign-in
- [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) and a Workers rate limiting binding: protect public auth routes
- [qrcode.react](https://www.npmjs.com/package/qrcode.react) for TOTP QR codes, and [Font Awesome](https://fontawesome.com) icons
- [DataTables](https://datatables.net) (`datatables.net-react`, `datatables.net-dt`): tables on the admin Users page and the dev pages
- [TypeScript](https://www.typescriptlang.org), [Oxlint](https://oxc.rs) and [cf](https://developers.cloudflare.com/workers/)
- [pnpm](https://pnpm.io) 12.29.0: package manager

## Architecture

One Worker serves one origin. Tenants are separated by path: `/t/{slug}/...`. The issuer URL format is `https://<host>/t/{slug}`. The Worker entry is [src/worker/index.ts](src/worker/index.ts).

| Route | Handled by | What it is |
| --- | --- | --- |
| `/healthz` | Worker | Returns `ok` |
| `/t/{slug}/api/v1/health` | Worker | Returns `{ "ok": true, "tenant": "<slug>" }` |
| `/api/v1/login/*` | Worker | Tenant-neutral passkey sign-in (`/login` page) |
| `/t/{slug}/api/v1/login/*` | Worker | Passkey sign-in and logout for one tenant |
| `/t/{slug}/api/v1/enroll/*` | Worker | Enrollment from an admin invitation |
| `/t/{slug}/api/v1/recover/*`, `/t/{slug}/api/v1/email/verify` | Worker | Self-service and assisted recovery |
| `/t/{slug}/api/v1/dash/*` | Worker | Signed-in user: profile, passkeys, TOTP, email, activity, step-up |
| `/t/{slug}/api/v1/admin/*` | Worker | Admins only: users, invitations, recoveries, apps, audit log, contact |
| `/t/{slug}/api/v1/oidc/*` | Worker | Authorize, token, userinfo and JWKS |
| `/t/{slug}/.well-known/openid-configuration` | Worker | OIDC discovery |
| `/t/{slug}/api/v1/email/test`, `/t/{slug}/api/v1/dev/auth/*`, `/api/v1/dev/tenants*`, `/api/v1/dev/token*` | Worker | Dev-only. See [Dev routes](#dev-routes) |
| `/`, `/login`, `/t/{slug}/...`, `/dev/*` | SPA (static assets) | Pages. Any other path falls back to the SPA |

In [cloudflare.config.ts](cloudflare.config.ts), `runWorkerFirst` lists the paths that go to the Worker before the static-assets lookup. `notFoundHandling: "single-page-application"` returns the SPA for every other unknown path. A new Worker route must be added to `runWorkerFirst`, or the SPA will answer it.

## Local development

Prerequisites:

- Node.js. Verified with v26.8.1. `package.json` has no `engines` field.
- pnpm 12.29.0, from the `packageManager` field in `package.json`. Corepack can install it: `corepack enable`.

```sh
git clone https://github.com/lmnfrs/AegisID.git
cd AegisID
pnpm install
cp .dev.vars.example .dev.vars
pnpm exec cf d1 migrations apply 6b492111-7b13-44a4-b4fa-7ee471ae7686 --local
pnpm dev
```

Then open <http://localhost:5173/>. The dev pages are at <http://localhost:5173/dev>.

- `pnpm install` may fail with `ERR_PNPM_IGNORED_BUILDS`. If it does, run `pnpm approve-builds` and allow `esbuild` and `workerd`. This is already set in `pnpm-workspace.yaml`. Both packages need native binaries. esbuild is the JavaScript bundler. workerd is the Workers runtime used locally.
- Fill in `.dev.vars` before you use sign-in. `.dev.vars.example` lists each value and how to generate it:
  - `JWT_PRIVATE_JWK` (access token signing key): run `node scripts/gen-jwt-key.mjs` and add the output as `JWT_PRIVATE_JWK='<json>'`. Without it, token signing fails.
  - `TOTP_ENC_KEY` (encrypts TOTP secrets): without it, TOTP fails.
  - `TURNSTILE_SECRET` (the Turnstile secret key): without it, routes that check Turnstile return 403. These include enrollment start, recovery and the dev passkey test.
  - `RP_NAME`, `RP_ID` and `RP_ORIGIN` are already set for local work. Values in `.dev.vars` override the `vars` in `cloudflare.config.ts`.
- If you change bindings or vars, run `pnpm cf-typegen`.
- `.dev.vars` is gitignored. `.dev.vars.example` is not secret and is committed.
- Passkeys work locally only at <http://localhost:5173>. Do not use `127.0.0.1` or a LAN IP. The passkey origin must match `RP_ORIGIN`.
- `pnpm dev` is the daily command. Do not use `cf dev` for daily work.
- The `EMAIL` binding is set to `remote: true`. The email test sends real mail, even in local development.

### Scripts

| Script | What it does |
| --- | --- |
| `pnpm dev` | Start the Vite dev server with the Worker at <http://localhost:5173> |
| `pnpm build` | Generate Worker types with `cf workers types`, type-check with `tsc -b`, then build with Vite. This is the only type-check. |
| `pnpm lint` | Run Oxlint (config in `.oxlintrc.json`) |
| `pnpm cf-typegen` | Run `cf workers types` to regenerate `.cloudflare/types/index.d.ts`. Run it after you change bindings or `vars` |
| `pnpm preview` | Run `cf dev` |
| `pnpm deploy` | Run `cf deploy`, which builds first |

No test runner is configured yet.

## Dev routes

> **Dev routes have no authentication.** They can create tenants, list users, run a passkey test, issue access tokens and send email. They must never be enabled in production.

The routes are mounted only when `import.meta.env.DEV` is true (the dev server) or when the build sets `VITE_SHOW_DEV=true`. The `/dev` pages use the same gate. A build with `VITE_SHOW_DEV=true` exposes them. Never set it for a public build.

Worker routes:

- `/api/v1/dev/tenants` (list and create tenants, list users per tenant)
- `/api/v1/dev/token` and `/api/v1/dev/token/verify` (issue and verify an access token)
- `/t/{slug}/api/v1/dev/auth/*` (passkey register and sign-in test)
- `/t/{slug}/api/v1/email/test` (send a test email)

Dev pages at `/dev`: Components, Tenants, Users, Passkey test, Email test, Token, and Recovery setup. The Worker routes are in `src/worker/dev/`, and the pages are in `src/web/pages/dev/`. The reference is in [docs/README.md](docs/README.md#development-only-endpoints).

## Project structure

```text
src/
  worker/             Cloudflare Worker (Hono). Routes are mounted in index.ts
    index.ts          Hono app, route mounting and the scheduled handler
    login/            Passkey sign-in, per tenant and tenant-neutral
    enroll/           Enrollment from an admin invitation
    recover/          Self-service and assisted recovery
    dash/             Signed-in user routes: passkeys, TOTP, email, activity
    admin/            Admin routes: users, invitations, recoveries, apps, audit log
    oidc/             Authorize, token, userinfo, discovery and JWKS
    dev/              Dev-only routes, no auth: tenants, webauthn, email, token
    lib/              Shared helpers: sessions, JWT, WebAuthn, TOTP, rate limits, Turnstile
    scheduled.ts     Daily job that clears old IP addresses and user agents
  web/                React SPA built by Vite
    App.tsx           Routes
    main.tsx          React entry point
    pages/            Home, sign-in, enrollment, recovery, dash/, admin/, dev/
    components/       Shared UI (ui.tsx), DataTable.tsx, and feature components
    lib/              Client helpers
migrations/           D1 SQL migrations, 0001 to 0019, applied in order
scripts/              gen-jwt-key.mjs (generates the JWT signing key)
docs/                 Design decisions (ADRs) and the API reference. See docs/README.md
openspec/             Behavior specifications (OpenSpec)
public/               Static files
cloudflare.config.ts  Worker, assets, D1, email, vars, secrets and cron config
vite.config.ts        Vite with the React and Cloudflare plugins
```

<!-- TODO(maintainer): list planned folders (routes, db, tests, ...) once the layout is decided. -->

## Design decisions

Design decisions are recorded in [docs/README.md](docs/README.md).

## Deployment

The target is Cloudflare Workers Builds from the `master` branch. <!-- TODO(maintainer): document the exact build and deploy commands set in the Cloudflare dashboard. They are not recorded in this repo. -->

- Apply migrations before you deploy the Worker.
- Previews share the production D1 database. Preview code and migrations affect live data.
- Never set `VITE_SHOW_DEV=true` on a public build.

Secrets are set with `cf workers secrets update <NAME> --worker aegisid --text <value>` and are never committed. Local secrets go in `.dev.vars`, which is gitignored. The Worker needs `JWT_PRIVATE_JWK`, `TOTP_ENC_KEY` and `TURNSTILE_SECRET`; [.dev.vars.example](.dev.vars.example) explains each one. Before the first deploy, and for previews, generate a signing key with `node scripts/gen-jwt-key.mjs` and run `pnpm exec cf workers secrets update JWT_PRIVATE_JWK --worker aegisid --text '<json>'`. Do not reuse local keys.

## Contributing

Changes to security-sensitive areas need maintainer review. These are auth, OIDC, crypto, database access and migrations.

## Security

Report vulnerabilities privately to the maintainers. Do not open public issues.

## License

[AGPL-3.0](LICENSE). If you run a modified version as a network service, you must offer the source code of your version to its users.
