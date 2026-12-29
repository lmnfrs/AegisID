# Tasks

## 1. Worker and database

- [ ] 1.1 Add `migrations/0016_oidc_client_status.sql`; verify all migrations apply in order to an empty database and existing apps become active
- [ ] 1.2 Return only active apps from `findOidcClient`; verify authorize, token and UserInfo refuse a disabled app
- [ ] 1.3 Add `PATCH /admin/services/:clientUuid`, and `status` in the list; verify every scenario in the spec deltas, including an app whose scopes sit in older slots
- [ ] 1.4 Add the three audit kinds; verify filter and search return them

## 2. SPA

- [ ] 2.1 Rebuild the app drawer as a working edit form with step-up, and remove unsupported fields from it and from the registration dialog; verify with the type check and review
- [ ] 2.2 Show and filter status in the list, choose scopes at registration, and remove the bulk bar and scope filter; verify with the type check and review

## 3. Documentation

- [ ] 3.1 Update the API reference, ADR 0008, `docs/README.md`, `src/worker/README.md` and the step-up route list; verify against the code
- [ ] 3.2 Update `BR-06`, `BR-16`, `BR-17`, `AC-A04.1`, `AC-A04.2` and `AC-A05.1` in the traceability matrix

## 4. Integration checks

- [ ] 4.1 Run the flow test in a throwaway environment, and the existing scope, recovery and suspension flows as regression
- [ ] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [ ] 4.3 Maintainer browser check

## Workflow follow-up

- Apply migration `0016` to the production database before pushing.
