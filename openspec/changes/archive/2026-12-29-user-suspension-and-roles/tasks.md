# Tasks

## 1. Worker

- [x] 1.1 Require an active user in `getSession`, `createSession`, sign-in, code exchange, UserInfo and all recovery steps; verify each path refuses a suspended user and still works for an active one
- [x] 1.2 Add the status and role routes in `src/worker/admin/accounts.ts`; verify every scenario in the spec deltas, including two admins acting on each other
- [x] 1.3 Add the four audit kinds; verify filter and search return them

## 2. SPA

- [x] 2.1 Connect suspend, reactivate, bulk suspend and role changes, with step-up and server errors; verify the signed-in admin is never a target
- [x] 2.2 Show the disabled message at sign-in and the four audit labels; verify with the type check and review

## 3. Documentation

- [x] 3.1 Update the API reference, `src/worker/README.md`, `AGENTS.md` and `docs/README.md`; verify against the code
- [x] 3.2 Update `BR-07`, `BR-16`, `BR-17`, `AC-U01.1`, `AC-A01.2`, `AC-A01.3` and `AC-A05.1` in the traceability matrix

## 4. Integration checks

- [x] 4.1 Run the flow test in a throwaway environment, and the existing recovery and scope flows as regression
- [x] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [x] 4.3 Maintainer browser check (confirmed by the maintainer on 2026-12-29)

## Verification record (2026-12-29)

Throwaway scripts ran the built Worker in Miniflare with an in-memory D1 database and software passkeys. Account changes: 64 checks passed, 0 failed, covering every scenario in the spec deltas, with 12 rounds each of two admins acting on each other and of sign-in racing a suspension. Regression: assisted and self-service recovery 83 passed, OIDC scopes 57 passed. The UI was checked by type check, lint and review only.
