# Tasks

## 1. Worker and database

- [ ] 1.1 Add `migrations/0017_activity_request_details.sql`; verify all migrations apply in order to an empty database
- [ ] 1.2 Record IP address and user agent in every event writer; verify each event kind stores them
- [ ] 1.3 Return both from the admin audit API only; verify the personal activity API does not contain them
- [ ] 1.4 Add the daily cleanup and its production trigger; verify with events on both sides of the 90-day limit
- [ ] 1.5 Require `authRateLimit` and `requireStepUp` on `POST /admin/services`; verify it is refused without step-up

## 2. SPA

- [ ] 2.1 Show both values in the event details and CSV export
- [ ] 2.2 Use `useStepUpSubmit` in the registration dialog

## 3. Documentation

- [ ] 3.1 Update the API reference, `docs/README.md`, `src/worker/README.md` and the step-up route list
- [ ] 3.2 Update `BR-16`, `BR-17`, `AC-A04.1`, `AC-A05.1` and `AC-A05.2` in the traceability matrix

## 4. Integration checks

- [ ] 4.1 Run the flow test in a throwaway environment, and the existing flows as regression
- [ ] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [ ] 4.3 Maintainer browser check

## Workflow follow-up

- Apply migration `0017` to the production database before pushing.
