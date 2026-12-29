# Design

## Context

ADR 0012 records the rules and alternatives. In the code:

- `getSession` is the single read behind `requireSession`, `requireAdmin` and `/oidc/authorize`.
- `findCredential` already joins `users`. Token exchange, UserInfo and recovery each read the user row themselves.
- D1 batches run one after another as transactions.

## Goals / Non-Goals

**Goals:** enforce suspension with conditions on existing queries; no schema change.

**Non-Goals:** a general user editing API.

## Decisions

**1. Conditions on reads plus cleanup on suspend.** Reads alone would let old sessions and links return after reactivation. Cleanup alone would miss a request that races with it.

**2. Batch gated by the acting admin.** Each statement requires the actor to be an active admin and all targets to exist in the tenant. Audit rows are inserted before the update, for rows that are about to change, as the cancel route in `recoveries.ts` does.

**3. IDs travel as one JSON array** read with `json_each`, so the query text does not depend on the input.

**4. `createSession` reports whether it created a session.** The insert requires an active user. Sign-in returns the disabled answer when nothing was inserted, and sets no cookie.

**5. The UI follows the server rule.** The drawer and bulk action exclude the signed-in admin instead of guessing who the last admin is.

`cloudflare.config.ts` does not change.

## Risks / Trade-offs

- [A path that reads users is missed] → Every `FROM users` and `JOIN users` in the Worker was listed, and the flow test covers each access path.
- [Users already marked suspended in the database lose access on deploy] → That is the intended meaning. Check for such rows before deploying, because previews use live data.
- [Self-lockout] → Admins cannot target themselves.
