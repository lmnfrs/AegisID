# Tasks

## 1. Remove the prototypes

- [ ] 1.1 Delete `Authorize.tsx`, `OidcConsentBanner.tsx` and `Logout.tsx`, their routes in `App.tsx`, and the Authorize link in `Home.tsx`; verify both URLs show the not-found page
- [x] 1.2 Remove the demo session handling and "Simulate SSO Login" from `PasskeyLoginCard.tsx`, keeping `safeReturnTarget` and the error simulators; verify `git grep -n 'aegis_demo_sso_user\|aegis_pending_authorize\|returnToAuthorize' src` finds nothing
- [x] 1.3 Remove `USE_REAL_LOGIN` and the mock branches from `usePasskeyAuth.ts`, and the mention in `AGENTS.md`; verify the real sign-in requests are unchanged in the diff
- [ ] 1.4 Remove `USE_MOCK_LOGOUT`, the localhost redirect list and the demo tenant fallback from `logout.ts`; verify an invalid tenant throws and the portal's Log out still works

## 2. Integration checks

- [x] 2.1 Confirm `openspec/traceability-matrix.md` needs no change, because no listed item refers to the removed files
- [x] 2.2 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`; verify all pass

Tasks 1.1 and 1.4 are implemented. They stay open until the maintainer's browser check.
