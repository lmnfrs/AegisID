# Tasks

## 1. Worker

- [ ] 1.1 Add the `scope` filter to `GET /admin/services`; verify it with the other filters
- [ ] 1.2 Add `POST /admin/services/status`; verify every scenario in the spec delta

## 2. SPA

- [ ] 2.1 Connect the scope filter
- [ ] 2.2 Connect the bulk buttons through a confirmation dialog with step-up
- [ ] 2.3 Remove the application URL and post-logout fields, and show the client type as text

## 3. Documentation

- [ ] 3.1 Update the API reference, `docs/README.md`, `src/worker/README.md` and the step-up route list
- [ ] 3.2 Add `AC-A04.3` and `AC-A04.4` and update `BR-17` in the traceability matrix

## 4. Integration checks

- [ ] 4.1 Run the flow test in a throwaway environment, and the existing flows as regression
- [ ] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [ ] 4.3 Maintainer browser check
