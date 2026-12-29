# Tasks

## 1. Worker and database

- [x] 1.1 Add `migrations/0019_login_challenges.sql`; verify all migrations apply in order to an empty database
- [x] 1.2 Share assertion verification between both sign-in routes and pass the slug to `createSession`; verify tenant sign-in still behaves the same
- [x] 1.3 Add `/api/v1/login/{options,verify}` and list them in `runWorkerFirst` for production and previews; verify every scenario in the spec delta
- [x] 1.4 Add the tenant name to new passkey labels; verify the options of all three registration routes

## 2. SPA

- [x] 2.1 Add the `/login` page
- [x] 2.2 Replace the demo links on the home page

## 3. Documentation

- [x] 3.1 Update the API reference, `docs/README.md`, `src/worker/README.md` and `AGENTS.md`
- [x] 3.2 Add `AC-U02.5`, `AC-U02.6` and `AC-U02.7` to the traceability matrix

## 4. Integration checks

- [x] 4.1 Run the flow test in a throwaway environment, and the existing flows as regression
- [x] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [x] 4.3 Maintainer browser check (confirmed by the maintainer on 2026-12-29)

## Verification record (2026-12-29)

- Temporary flow scripts against a throwaway database: neutral sign-in 157 passed, login CSRF 12, audit details and contact 83, app editing 53, recovery 83, suspension 64, scopes 57; none failed. The scripts are not in the repository.
- `pnpm build`, `pnpm lint` and `openspec validate --all --strict` pass.
- The maintainer confirmed the browser check (4.3).

## Workflow follow-up

- Migration `0019` was applied to the production database on 2026-12-29, before the push.
