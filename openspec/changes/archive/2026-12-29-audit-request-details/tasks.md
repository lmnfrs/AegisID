# Tasks

## 1. Worker and database

- [x] 1.1 Add `migrations/0017_activity_request_details.sql`; verify all migrations apply in order to an empty database
- [x] 1.2 Record IP address and user agent in every event writer; verify each event kind stores them
- [x] 1.3 Return both from the admin audit API only; verify the personal activity API does not contain them
- [x] 1.4 Add the daily cleanup and its production trigger; verify with events on both sides of the 90-day limit
- [x] 1.5 Require `authRateLimit` and `requireStepUp` on `POST /admin/services`; verify it is refused without step-up

## 2. SPA

- [x] 2.1 Show both values in the event details and CSV export
- [x] 2.2 Use `useStepUpSubmit` in the registration dialog

## 3. Documentation

- [x] 3.1 Update the API reference, `docs/README.md`, `src/worker/README.md` and the step-up route list
- [x] 3.2 Update `BR-16`, `BR-17`, `AC-A04.1`, `AC-A05.1` and `AC-A05.2` in the traceability matrix

## 4. Integration checks

- [x] 4.1 Run the flow test in a throwaway environment, and the existing flows as regression
- [x] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [x] 4.3 Maintainer browser check (confirmed by the maintainer on 2026-12-29)

## Verification record (2026-12-29)

- Temporary flow scripts against a throwaway database: audit details and contact 83 passed, app editing 53, recovery 83, suspension 64, scopes 57; none failed. The scripts are not in the repository.
- `pnpm build`, `pnpm lint` and `openspec validate --all --strict` pass.
- The maintainer confirmed the browser check (4.3). The production cron trigger has not run yet.

## Workflow follow-up

- Migration `0017` was applied to the production database on 2026-12-29, before the push.
