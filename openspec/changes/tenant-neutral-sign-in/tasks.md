# Tasks

## 1. Worker and database

- [ ] 1.1 Add `migrations/0019_login_challenges.sql`; verify all migrations apply in order to an empty database
- [ ] 1.2 Share assertion verification between both sign-in routes and pass the slug to `createSession`; verify tenant sign-in still behaves the same
- [ ] 1.3 Add `/api/v1/login/{options,verify}` and list them in `runWorkerFirst` for production and previews; verify every scenario in the spec delta
- [ ] 1.4 Add the tenant name to new passkey labels; verify the options of all three registration routes

## 2. SPA

- [ ] 2.1 Add the `/login` page
- [ ] 2.2 Replace the demo links on the home page

## 3. Documentation

- [ ] 3.1 Update the API reference, `docs/README.md`, `src/worker/README.md` and `AGENTS.md`
- [ ] 3.2 Add `AC-U02.5`, `AC-U02.6` and `AC-U02.7` to the traceability matrix

## 4. Integration checks

- [ ] 4.1 Run the flow test in a throwaway environment, and the existing flows as regression
- [ ] 4.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`
- [ ] 4.3 Maintainer browser check

## Workflow follow-up

- Apply migration `0019` to the production database before pushing.
