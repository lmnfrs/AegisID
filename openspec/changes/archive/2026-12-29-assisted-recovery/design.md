# Design

## Context

ADR 0011 records the decision and its alternatives. This file covers how it fits the code.

- `src/worker/recover/index.ts` already issues a recovery JWT backed by `recovery_grants`, and replaces credentials in one batch that depends on that row.
- `src/worker/admin/enrollment.ts` is the pattern for an admin action that emails a link: step-up, hashed token, conditional insert, audit row in the same batch, then mail.
- `src/web/hooks/useStepUpSubmit.ts` and `ApproveEnrollmentDialog.tsx` are the matching UI pattern.
- `recovery_tokens.kind` has a CHECK constraint, so it cannot hold a new kind without a table rebuild.

## Goals / Non-Goals

**Goals:** reuse the existing grant and passkey step; leave self-service behavior exactly as it is.

**Non-Goals:** a general request workflow, and enforcing suspension outside the new routes.

## Decisions

**1. New table for the link and its history.** `assisted_recoveries` holds the token hash and timestamps. Status is computed in SQL when read, so no job has to expire rows. An opened recovery counts as expired 10 minutes after `opened_at`, when its grant ends. A stored status column was rejected because it would go stale.

**2. Link the grant with a nullable column.** `recovery_grants.assisted_recovery_id` tells the completion batch which rules apply. The decision comes from the database, not from a claim in the JWT or from the client.

**3. One helper issues grants.** Signing the JWT and inserting the grant move into a function used by both exchange routes, so their lifetimes, audience and scope cannot drift apart.

**4. Open, then grant.** Exchange runs one conditional `UPDATE ... RETURNING`, then inserts the grant only if the recovery is still not cancelled. If the Worker fails in between, the link is spent and the admin issues a new one.

**5. Completion order.** Inside the existing batch, the assisted-only statements run after the credential insert and before the grant is deleted. Each requires both the new credential and a grant row with an `assisted_recovery_id`.

**6. Cancel and complete cannot both win.** Both are D1 batches, which run one after another. Cancel removes the grant and completion requires it. Cancel only matches rows without `completed_at`.

**7. Move shared admin types out of `context/mock`.** Real screens import types and two pure helpers from the mock file. They move to `src/web/lib/adminTypes.ts`, and the mock folder is deleted.

Migration `0015` is new; no applied migration is edited. `cloudflare.config.ts` does not change, so preview and production stay in step.

## Risks / Trade-offs

- [A stolen admin session issues recoveries] → Step-up is required, the link goes only to the user's mailbox, and the event is audited.
- [The user's mailbox is compromised] → 15-minute single-use link, notices, and Cancel. The remaining risk is accepted in ADR 0011.
- [Self-service recovery breaks] → Regression checks cover it, including that TOTP is kept.
- [No automated tests in the repo] → A scripted flow test against a throwaway database covers every scenario.

## Migration Plan

Apply `0015` before deploying the Worker. It only adds a table and a nullable column, so the previous Worker keeps working and rollback needs no database change.
