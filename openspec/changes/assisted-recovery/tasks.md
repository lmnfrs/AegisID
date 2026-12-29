# Tasks

## 1. Worker and database

- [x] 1.1 Add `migrations/0015_assisted_recoveries.sql`; verify all migrations apply in order to an empty database
- [x] 1.2 Add `POST /admin/users/:id/recovery` in `src/worker/admin/recoveries.ts`; verify each eligibility, step-up and mail failure scenario
- [x] 1.3 Add `GET /admin/recoveries` and `POST /admin/recoveries/:id/cancel`; verify every status, tenant isolation, invalid parameters and cancelling in each state
- [x] 1.4 Extract the grant helper and add `POST /recover/assisted`; verify the exchange scenarios, including two simultaneous requests
- [x] 1.5 Extend the completion batch for assisted grants; verify TOTP is removed for assisted recovery and kept for self-service recovery
- [x] 1.6 Add the two audit kinds to `src/worker/lib/activity-events.ts`; verify filter and search return them

## 2. SPA

- [x] 2.1 Move shared types and helpers to `src/web/lib/adminTypes.ts` and delete `src/web/context/mock/` and `RecoveryDecisionDialog.tsx`; verify `git grep context/mock src` finds nothing
- [ ] 2.2 Add the issue dialog and drawer action; verify it requires the identity confirmation and handles step-up and server errors
- [ ] 2.3 Rebuild the admin recovery screen on the API and rename the menu item; verify loading, empty, error, filter and cancel states
- [ ] 2.4 Handle `#assist=` links on the recovery page and correct the TOTP help text; verify the token leaves the URL and the success text mentions TOTP setup
- [ ] 2.5 Add labels for the two audit kinds; verify they show in the audit log and its filter

## 3. Documentation

- [x] 3.1 Update the admin and recovery API references, `docs/README.md`, `src/worker/README.md` and `AGENTS.md`; verify routes, statuses and errors match the code
- [x] 3.2 Update `BR-01`, `BR-10`, `BR-16`, `AC-U06.*`, `AC-A02.*`, `AC-A03.*` and `AC-A05.1` in the traceability matrix; verify each cited file exists

## 4. Integration checks

- [x] 4.1 Run the full flow in a throwaway environment and record the result for each spec scenario
- [ ] 4.2 Check the admin and recovery screens in a browser
- [x] 4.3 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`; verify all pass

## Workflow follow-up

- Maintainer review of the auth and migration diff.
- Apply migration `0015` to the deployed database before deploying the Worker.
- Archive the change.

## Verification record (2026-12-29)

A throwaway script ran the built Worker in Miniflare with an in-memory D1 database, all migrations, captured email, a stubbed Turnstile answer and a software passkey: 83 checks passed, 0 failed. It covers every scenario in the spec deltas except the UI confirmation in AC-U06.1. Sessions were inserted directly.

Tasks 2.2 to 2.5 are implemented and pass the type check and lint. They stay open, with 4.2, until the maintainer's browser check.
