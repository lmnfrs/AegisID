# Proposal

## Why

Two prototype pages are reachable by anyone and imitate real security steps. `/t/:slug/authorize` shows a consent page that makes up an authorization code in the browser. `/logout` falls back to a hardcoded demo tenant and redirects only to localhost apps. Both misrepresent what the identity provider does.

## What Changes

- Remove the `/t/:slug/authorize` page. The real endpoint, `/t/:slug/api/v1/oidc/authorize`, has no consent step (ADR 0008) and does not change.
- Remove the `/logout` page. The portal's Log out button keeps using `POST /t/:slug/api/v1/login/logout`.
- Remove the unused mock branches from sign-in and logout, the demo session keys, and the "Simulate SSO Login" control.
- Remove the Authorize link from the home page.

In scope: no `BR-*`, `US-*` or `AC-*` item changes. Related: `US-U02` (`AC-U02.4`) and `US-U03` (`AC-U03.1`), whose server behavior is unchanged.

Out of scope: a consent step, app-initiated logout (end-session), the other home page demo links, and the dev-only error simulators on the login card.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. No spec describes these prototype pages, so the change sets `skip_specs: true`.

## Impact

- **SPA:** `src/web/App.tsx`, `src/web/pages/{Authorize,Logout,Home}.tsx`, `src/web/components/auth/{OidcConsentBanner,PasskeyLoginCard}.tsx`, `src/web/hooks/usePasskeyAuth.ts`, `src/web/lib/logout.ts`.
- **Docs:** `AGENTS.md`.
- `/t/:slug/authorize` and `/logout` show the not-found page. No page in the app links to `/logout`.
- No Worker, database or configuration change.
