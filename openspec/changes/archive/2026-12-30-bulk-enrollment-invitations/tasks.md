# Tasks

## 1. Worker

- [x] 1.1 Move the invitation statements and email into helpers in `src/worker/admin/enrollment.ts`; verify with a scripted check that the single route still returns `200`, `404`, `409` and `502` as before
- [x] 1.2 Add `POST /admin/users/invitations`; verify with a scripted check every scenario of the first two requirements, including 50 users, distinct links and one event per user
- [x] 1.3 Update the admin API reference, the route table in `docs/README.md`, `src/worker/README.md` and the note in ADR 0010; verify `pnpm build` in `docs-site/` finds no dead links

## 2. SPA

- [x] 2.1 Add the client call and the bulk dialog; verify `pnpm build` passes and the dialog covers mixed selection, more than 50 users, step-up and errors
- [x] 2.2 Enable the bulk button for several pending users and show the result; verify in the code that failed users stay selected and that a full failure shows as an error

## 3. Integration checks

- [x] 3.1 Add `AC-A02.3` to `openspec/traceability-matrix.md` and update the `BR-17` route list; verify each cited file exists
- [x] 3.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`; verify all pass
- [x] 3.3 Hand the maintainer a browser checklist for the bulk bar, dialog and result message; verify they confirm it

## Workflow follow-up

- Maintainer review of the Worker diff.
- Archive the change.

## Verification record (2026-12-30)

A throwaway script ran the Worker source in Miniflare with an in-memory D1 database, all migrations, captured email with injected failures, and a stubbed Turnstile answer and rate limiter: 37 checks passed, 0 failed. It covers the Worker scenarios, the single invitation route, and opening old and new links at `/enroll/start`. Sessions were inserted directly.

The UI scenarios were checked by type check, build and code review. The maintainer confirmed the browser check of task 3.3 on 2026-12-30.
