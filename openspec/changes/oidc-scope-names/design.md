# Design

## Context

See proposal.md for motivation. Constraints found in the code:

- `oidc_client_scopes` links an app to `oidc_scopes`, which already stores unique names. `enabled` is the allowlist switch.
- Migration `0011` requires a `scope_slot` on every row. Triggers reserve slot 0 for `openid` and make assignments immutable.
- `auth_codes.scope` is `TEXT NOT NULL`, so names fit without a schema change.
- Codes live 60 seconds and access tokens 60 minutes. There are no refresh tokens.
- ADR 0008 decided that unknown scopes are dropped and duplicates removed. The mask implementation departed from it without a new ADR.
- No test runner is configured.

## Goals / Non-Goals

**Goals:** one scope format, names, from request to token to admin API; less code than today.

**Non-Goals:** supporting both formats, and cleaning up the schema.

## Decisions

**1. Names everywhere, no internal mask.** With three scopes, set membership is simple and readable. Names outside with masks inside would keep the conversion code for no benefit.

**2. One parser in `shared.ts`.** It returns the supported names in catalog order (`openid`, `profile`, `email`) without duplicates, or `null` if the value is missing, repeated, longer than `MAX_TEXT_LENGTH`, or not valid RFC 6749 scope syntax (single spaces between tokens). A fixed order makes the stored and returned value predictable.

**3. Ignore unsupported names; reject disabled ones.** Common libraries add names such as `offline_access`, and ADR 0008 already drops them. A supported scope that is disabled for the app is a configuration error, so it keeps returning `invalid_scope` as today. Silently narrowing it was considered, but it hides the mistake.

**4. No compatibility with stored masks.** A mask parses to no supported names, so it fails the `openid` check. Old codes return `invalid_grant` for up to 60 seconds and old access tokens return `403` for up to 60 minutes. A compatibility path would keep all the slot code for one hour of benefit.

**5. UserInfo requires `client_uuid`.** Every current access token has it. The `client_id` fallback only served older tokens that have expired, so it is removed.

**6. No migration.** The admin API must still supply `scope_slot`, so it writes `scope_slot = scope_id`, which matches the trigger's own default mapping and satisfies every constraint. Existing rows keep their slots; nothing reads them. Dropping the column would mean rebuilding a table with triggers, and can be done separately.

**7. Admin API uses `scopes` names and rejects unsupported ones.** Registration is configuration, so a typo should fail, unlike an authorization request. `scopeIds` becomes an unknown field and returns `400`. The SPA does not send it.

**8. Record the decision in ADR 0008.** Add a dated section, following that file's existing cookie update, rather than a new ADR that restates its scope rule.

`cloudflare.config.ts` does not change, so preview and production stay in step.

## Risks / Trade-offs

- [A deployed app sends masks] → Before deployment, list `oidc_clients` in the deployed database and tell app owners.
- [A parsing mistake releases extra claims] → UserInfo and `/token` both recheck the granted names against the enabled allowlist; the maintainer reviews the diff.
- [No automated tests] → Run a scripted flow against a separate local D1 database, covering every scenario in the spec deltas.
- [`scope_slot` is left unused] → Document it as unused in `docs/api/v1/oidc/README.md`.

## Migration Plan

Deploy the Worker and SPA together, as one Worker already does. To roll back, redeploy the previous version: rows written by the new version use valid slots. Codes and tokens issued by the new version also remain readable, because the previous version still accepts names.
