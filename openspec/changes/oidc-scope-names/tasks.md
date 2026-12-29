# Tasks

## 1. OIDC endpoints

- [x] 1.1 In `src/worker/oidc/shared.ts`, replace the mask and slot helpers with the name parser from design decision 2, and make `findOidcClient` return the client's enabled supported scope names; verify that `git grep -nE 'scopeMask|scopeSlots|SCOPE_BIT|scopeBitForId' src/worker` finds nothing once 1.2–1.4 and 2.1 are done
- [x] 1.2 Update `authorize.ts` to validate names and store the granted names; verify `openid profile email` succeeds, `email openid offline_access email` grants `openid email`, and `15`, a missing `openid`, a malformed value and a disabled scope each redirect with `invalid_scope`
- [x] 1.3 Update `token.ts` to recheck granted names and return them in the response and access token; verify a scope disabled after authorization returns `invalid_grant`
- [x] 1.4 Update `userinfo.ts` to release claims by name and require `client_uuid`; verify claims for `openid`, `openid profile` and `openid email`, `403` with `scope="openid"` for a mask token, and `401` for a disabled scope
- [x] 1.5 Update `docs/api/v1/oidc/{README,authorize,token,userinfo}.md` and `src/worker/README.md`, and add the dated scope section to ADR 0008; verify `git grep -niE 'hexadecimal|scope mask' docs src/worker/README.md` finds only text saying masks are no longer accepted

## 2. Admin API and UI

- [x] 2.1 Replace `scopeIds` and `scopeSlots` with `scopes` in `src/worker/admin/services.ts`, writing `scope_slot = scope_id`; verify default and restricted creation, listing, and `400` for missing `openid`, a repeated name, an unsupported name and `scopeIds`
- [x] 2.2 Remove `offline_access` from `src/web/lib/oidcScopes.ts` and its special case in `CreateServiceModal.tsx`, and pass the API's `scopes` to the drawer in `AdminServices.tsx`; verify an app limited to `openid email` shows exactly those two checked
- [x] 2.3 Update the OIDC apps section of `docs/api/v1/admin/README.md`; verify its example matches a real response

## 3. Integration checks

- [x] 3.1 Update `BR-19`, `AC-U03.1`, `AC-A04.2` and the OIDC reconciliation row in `openspec/traceability-matrix.md`, and the Purpose of `openspec/specs/oidc-sso/spec.md`; verify neither describes masks or slots as current behavior in those places (the `AC-U03.1` scenario title keeps the word "mask" because `openspec validate` rejects renamed scenarios)
- [x] 3.2 Run the whole flow (register app, authorize, token, UserInfo) against a separate local D1 database and record the result for every scenario in the spec deltas
- [x] 3.3 Run `pnpm build`, `pnpm lint` and `openspec validate --all --strict`; verify all pass

## Workflow follow-up

- Maintainer review of the OIDC diff.
- Before deployment, list the registered apps in the deployed database and notify owners of any that send masks.
- Archive the change with `openspec-archive-change`.

## Verification record (2026-12-29)

A throwaway script ran the built Worker code in Miniflare with an in-memory D1 database and all migrations applied: 57 checks passed, 0 failed. Sessions were inserted directly, so passkey sign-in was not exercised.

| Spec scenario | Result |
| --- | --- |
| AC-U03.1, disallowed scope, unauthenticated redirect | Pass |
| AC-U03.2, code burned on PKCE mismatch, scope disabled before exchange | Pass |
| AC-U03.3, authorizing several apps from one session | Pass |
| UserInfo claims, insufficient or disabled scope, mask token | Pass |
| Standard request, unsupported and repeated names, hexadecimal mask | Pass |
| AC-A04.1, AC-A04.2, default and restricted scopes | Pass |

The app drawer was checked by rendering the component with `openid email`, not in a browser.
