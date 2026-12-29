# Tasks

## 1. Worker

- [x] 1.1 Add the `scope` filter to `GET /admin/services`; verify it with the other filters
- [x] 1.2 Add `POST /admin/services/status`; verify every scenario in the spec delta

## 2. SPA

- [x] 2.1 Connect the scope filter
- [x] 2.2 Connect the bulk buttons through a confirmation dialog with step-up
- [x] 2.3 Remove the application URL and post-logout fields, and show the client type as text

## 3. Documentation

- [x] 3.1 Update the API reference, `docs/README.md`, `src/worker/README.md` and the step-up route list
- [x] 3.2 Add `AC-A04.3` and `AC-A04.4` and update `BR-17` in the traceability matrix

## 4. Integration checks

- [x] 4.1 Run the flow test in a throwaway environment, and the existing flows as regression
- [x] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [x] 4.3 Maintainer browser check (confirmed by the maintainer on 2026-12-29)

## Verification record (2026-12-29)

- Temporary flow scripts against a throwaway database: scope filter and bulk status 63 passed; neutral sign-in 157, audit details and contact 83, app editing 53, recovery 83, suspension 64, scopes 57 as regression. One audit check failed once in a parallel run and passed on repeat: it searches for text that can occur in a random ID. The scripts are not in the repository.
- `pnpm build`, `pnpm lint` and `openspec validate --all --strict` pass.
- The maintainer confirmed the browser check (4.3).
