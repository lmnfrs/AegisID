# Tasks

## 1. Worker and database

- [x] 1.1 Add `migrations/0018_tenant_contact.sql`; verify all migrations apply in order to an empty database
- [x] 1.2 Add `GET /dash/contact` and `PUT /admin/contact`; verify every scenario in the spec deltas
- [x] 1.3 Add the `tenant_contact_updated` audit kind; verify filter and search return it

## 2. SPA

- [x] 2.1 Build the contact page with an admin edit dialog
- [x] 2.2 Build the settings page with the theme choice
- [x] 2.3 List remembered tenants in the tenant menu
- [x] 2.4 Add the recovery email dialog to the profile page

## 3. Documentation

- [x] 3.1 Update the API reference, `docs/README.md`, `src/worker/README.md` and the step-up route list
- [x] 3.2 Add `US-U09` and `US-A06`, and update `BR-16`, `BR-17` and `AC-U04.4` in the traceability matrix

## 4. Integration checks

- [x] 4.1 Run the flow test in a throwaway environment, and the existing flows as regression
- [x] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [x] 4.3 Maintainer browser check (confirmed by the maintainer on 2026-12-29)

## Verification record (2026-12-29)

- Temporary flow scripts against a throwaway database: audit details and contact 83 passed, app editing 53, recovery 83, suspension 64, scopes 57; none failed. The scripts are not in the repository.
- `pnpm build`, `pnpm lint` and `openspec validate --all --strict` pass.
- The maintainer confirmed the browser check (4.3). The production cron trigger has not run yet.

## Workflow follow-up

- Migration `0018` was applied to the production database on 2026-12-29, before the push.
