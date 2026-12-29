# Tasks

## 1. Worker and database

- [ ] 1.1 Add `migrations/0018_tenant_contact.sql`; verify all migrations apply in order to an empty database
- [ ] 1.2 Add `GET /dash/contact` and `PUT /admin/contact`; verify every scenario in the spec deltas
- [ ] 1.3 Add the `tenant_contact_updated` audit kind; verify filter and search return it

## 2. SPA

- [ ] 2.1 Build the contact page with an admin edit dialog
- [ ] 2.2 Build the settings page with the theme choice
- [ ] 2.3 List remembered tenants in the tenant menu
- [ ] 2.4 Add the recovery email dialog to the profile page

## 3. Documentation

- [ ] 3.1 Update the API reference, `docs/README.md`, `src/worker/README.md` and the step-up route list
- [ ] 3.2 Add `US-U09` and `US-A06`, and update `BR-16`, `BR-17` and `AC-U04.4` in the traceability matrix

## 4. Integration checks

- [ ] 4.1 Run the flow test in a throwaway environment, and the existing flows as regression
- [ ] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [ ] 4.3 Maintainer browser check

## Workflow follow-up

- Apply migration `0018` to the production database before pushing.
