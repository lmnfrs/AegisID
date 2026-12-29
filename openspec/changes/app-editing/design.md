# Design

## Context

- `findOidcClient` in `src/worker/oidc/shared.ts` is the only lookup used by authorize, token and UserInfo.
- `/token` compares the redirect URI with the one stored in the code, not with the app's current one.
- `oidc_client_scopes` rows cannot be deleted and their slot cannot change (triggers from migration `0011`). Apps registered before scope names may have a scope in a slot other than its catalog ID.
- `POST /admin/services` already has the validation to reuse.

## Goals / Non-Goals

**Goals:** one edit route; disabling an app takes effect on the next request.

**Non-Goals:** revoking ID tokens or sessions that apps already hold.

## Decisions

**1. A status column.** `oidc_clients.status` is `active` or `disabled`, default `active`. Reusing the `openid` scope row as an on/off switch was rejected, because it hides the meaning and mixes with scope edits.

**2. Address apps by `clientUuid`.** It is immutable, while a client ID could be reused if apps are ever deleted.

**3. Enforce in `findOidcClient`.** It only returns active apps, so all three endpoints answer as they do for an unknown app.

**4. Delete unused codes** when the redirect URI changes or the app is disabled, because the code itself carries the old URI.

**5. Optimistic check.** The handler reads the app, works out what changes, and runs a batch in which every statement requires the app to still match what was read. No match returns `409`.

**6. Scopes.** Existing rows are updated through `enabled`. A missing row is inserted with the app's highest slot plus one, which is always free and satisfies the triggers.

**7. Step-up for edits.** A stolen admin cookie could otherwise point an app's redirect URI at another site.

**8. Unsupported fields stay disabled.** The maintainer chose to keep them visible. They must not block saving, so they are not `required` and are left out of the request.

ADR 0008 gets a dated update for app status and editing.

## Risks / Trade-offs

- [The Worker is deployed before the migration] → Sign-in to every app would fail, because the lookup reads the new column. Apply `0016` first. The old Worker ignores the column.
- [An admin saves a wrong redirect URI] → Sign-in to that app stops until it is corrected. The dialog says so before saving.
- [ID tokens outlive a disabled app] → Up to 60 minutes, as documented for suspension.

## Migration Plan

Apply `0016` to the production database, which previews also use, and then push. Rollback needs no database change.
