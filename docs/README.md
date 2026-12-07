# Docs

This directory holds the project's design records: Architecture Decision Records (ADRs) under `adr/`, in Michael Nygard's format. They record decisions that are hard to reverse, such as RP ID, tenancy and key formats, and the context and trade-offs behind them. Each ADR states whether it is Accepted or Proposed, and an Accepted ADR is the reference for why the code is the way it is.

| Number | Title | Status | Link |
| --- | --- | --- | --- |
| 0001 | WebAuthn RP ID and origins | Accepted | [adr/0001-rp-id.md](adr/0001-rp-id.md) |
| 0002 | Path-based tenancy and UUID keys | Accepted | [adr/0002-tenancy-and-keys.md](adr/0002-tenancy-and-keys.md) |
| 0003 | Where OIDC endpoints live | Accepted | [adr/0003-oidc-endpoint-paths.md](adr/0003-oidc-endpoint-paths.md) |
| 0004 | Access token format and signing | Accepted | [adr/0004-access-token-signing.md](adr/0004-access-token-signing.md) |
| 0005 | Rate limiting public passkey routes | Accepted | [adr/0005-rate-limiting.md](adr/0005-rate-limiting.md) |
| 0006 | Email recovery with TOTP | Accepted | [adr/0006-email-recovery.md](adr/0006-email-recovery.md) |
| 0007 | Turnstile bot protection on public auth routes | Accepted | [adr/0007-turnstile-bot-protection.md](adr/0007-turnstile-bot-protection.md) |
| 0008 | PKCE and browser sessions for the authorization code flow | Accepted | [adr/0008-pkce-and-sessions.md](adr/0008-pkce-and-sessions.md) |
| 0009 | Passkey management for signed-in users | Accepted | [adr/0009-passkey-management.md](adr/0009-passkey-management.md) |

## API reference

Reference pages for the routes the Worker serves today. Health, recovery (ADR 0006), login, signed-in (dash), admin and OIDC routes are not dev-only. The routes under `/dev` and the dev passkey, token and email routes are dev-only and have no authentication. OIDC routes are documented in api/v1/oidc.md and one page per endpoint (oidc-authorize.md, oidc-token.md, oidc-userinfo.md). Login routes are in api/v1/login.md, signed-in routes in api/v1/dash.md and admin routes in api/v1/admin.md. Discovery, JWKS and end-session are not implemented.

| Page | Covers |
| --- | --- |
| [api/dev/passkeys.md](api/dev/passkeys.md) | Passkey register and sign-in under `/t/:slug/api/v1/dev/auth` |
| [api/dev/tenants.md](api/dev/tenants.md) | Tenant and user listing under `/api/v1/dev/tenants` |
| [api/dev/token.md](api/dev/token.md) | Access token issue and verify under `/api/v1/dev/token`, and the token format |
| [api/v1/health.md](api/v1/health.md) | `/healthz` and tenant health |
| [api/v1/recovery.md](api/v1/recovery.md) | Email recovery and email verification under `/t/:slug/api/v1` |
| [api/v1/login.md](api/v1/login.md) | Passkey sign-in, session cookie and logout under `/t/:slug/api/v1/login` |
| [api/v1/dash.md](api/v1/dash.md) | Signed-in user routes (cookie session): profile, TOTP enrollment and email change under `/t/:slug/api/v1/dash` |
| [api/v1/stepup.md](api/v1/stepup.md) | Step-up window for sensitive routes under `/t/:slug/api/v1/dash/stepup`, which routes need it, and how to protect a new one |
| [api/v1/admin.md](api/v1/admin.md) | Admin routes (cookie session and `admin` role) under `/t/:slug/api/v1/admin`, and how to promote a user |
| [api/v1/oidc.md](api/v1/oidc.md) | OIDC overview: flow, client registration, tokens and gaps under `/t/:slug/api/v1/oidc` |
| [api/v1/oidc-authorize.md](api/v1/oidc-authorize.md) | `GET authorize` |
| [api/v1/oidc-token.md](api/v1/oidc-token.md) | `POST token` |
| [api/v1/oidc-userinfo.md](api/v1/oidc-userinfo.md) | `GET\|POST userinfo` |
| [api/dev/email.md](api/dev/email.md) | Dev email test route under `/t/:slug/api/v1/email` |

## Adding an ADR

- Use the next free number, zero-padded to four digits, as `adr/NNNN-short-title.md`, and copy the format of an existing ADR.
- Never rewrite an Accepted ADR. To change a decision, write a new ADR and set the old one's Status to `Superseded by NNNN`.
- Update the index table above when you add or change an ADR.
