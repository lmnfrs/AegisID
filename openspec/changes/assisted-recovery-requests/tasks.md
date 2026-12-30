# Tasks

## 1. Decision and database

- [ ] 1.1 Write `docs/adr/0015-assisted-recovery-requests.md`, add a pointer to it in ADR 0011 and list it in `docs/README.md`; verify `pnpm build` in `docs-site/` finds no dead links
- [ ] 1.2 Add `migrations/0020_recovery_requests.sql`; verify all migrations apply in order to an empty database

## 2. Worker

- [ ] 2.1 Add `POST /recover/assisted/request`; verify with a scripted check that eligible, ineligible, repeated and expired cases match the spec and that valid addresses get identical replies
- [ ] 2.2 Remove the user's request in the `/recover/passkey/verify` batch; verify with a scripted check for self-service and assisted recovery, and that self-service still keeps TOTP
- [ ] 2.3 Add `GET /admin/recovery-requests`; verify tenant isolation, paging, expiry, ineligible users and invalid parameters with a scripted check
- [ ] 2.4 Add `POST /admin/recovery-requests/:id/dismiss`; verify the audit event, the `404` cases and two simultaneous calls with a scripted check
- [ ] 2.5 Close the request after `POST /admin/users/:id/recovery` sends its email; verify it closes on success and stays open on `502`, `409` and closed step-up
- [ ] 2.6 Add `recovery_request_dismissed` to `src/worker/lib/activity-events.ts`; verify the audit filter and search return it
- [ ] 2.7 Update the recovery and admin API references, `src/worker/README.md` and `AGENTS.md`; verify routes, statuses and errors match the code

## 3. SPA

- [ ] 3.1 Add the request form to the public recovery page, reached from the email form and the TOTP step; verify `pnpm build` passes and the success text does not say whether an account exists
- [ ] 3.2 Add the open requests section to `AdminRecoveries.tsx` with Review and Dismiss, reusing `AssistedRecoveryDialog`; verify loading, empty, error and own-request states in the code and with `pnpm build`
- [ ] 3.3 Add the audit label and filter option for the new kind; verify `pnpm build` passes and the label appears wherever `recovery_cancelled` does

## 4. Integration checks

- [ ] 4.1 Run the full flow in a throwaway environment (request, review, issue, open link, new passkey) and record the result for each spec scenario
- [ ] 4.2 Hand the maintainer a browser checklist for the recovery page, the admin page and the audit log; verify they confirm it
- [ ] 4.3 Add `AC-U06.3` and `AC-A03.3` and update `BR-01`, `BR-10`, `BR-14`, `BR-16`, `BR-17` and `AC-A05.1` in `openspec/traceability-matrix.md`; verify each cited file exists
- [ ] 4.4 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`; verify all pass

## Workflow follow-up

- Maintainer review of the recovery and migration diff.
- Apply migration `0020` to the deployed database before deploying the Worker.
- Archive the change.
