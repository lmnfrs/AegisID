# Tasks

## 1. Worker and database

- [x] 1.1 Add `migrations/0016_oidc_client_status.sql`; verify all migrations apply in order to an empty database and existing apps become active
- [x] 1.2 Return only active apps from `findOidcClient`; verify authorize, token and UserInfo refuse a disabled app
- [x] 1.3 Add `PATCH /admin/services/:clientUuid`, and `status` in the list; verify every scenario in the spec deltas, including an app whose scopes sit in older slots
- [x] 1.4 Add the three audit kinds; verify filter and search return them

## 2. SPA

- [x] 2.1 Rebuild the app drawer as a working edit form with step-up, keeping unsupported fields visible but disabled; verify with the type check and review
- [x] 2.2 Show and filter status in the list, and choose scopes at registration; verify with the type check and review

## 3. Documentation

- [x] 3.1 Update the API reference, ADR 0008, `docs/README.md`, `src/worker/README.md` and the step-up route list; verify against the code
- [x] 3.2 Update `BR-06`, `BR-16`, `BR-17`, `AC-A04.1`, `AC-A04.2` and `AC-A05.1` in the traceability matrix

## 4. Integration checks

- [x] 4.1 Run the flow test in a throwaway environment, and the existing scope, recovery and suspension flows as regression
- [x] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [x] 4.3 Maintainer browser check (confirmed by the maintainer on 2026-12-29)

## Verification record (2026-12-29)

- Temporary flow scripts against a throwaway database: app editing 53 passed, suspension 64, recovery 83, scopes 57; none failed. The scripts are not in the repository.
- `pnpm build`, `pnpm lint` and `openspec validate --all --strict` pass.
- The maintainer confirmed the browser check (4.3).

## Workflow follow-up

- Migration `0016` was applied to the production database on 2026-12-29, before the push.
