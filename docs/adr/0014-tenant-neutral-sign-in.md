# 0014. Tenant-neutral sign-in

- Status: Accepted
- Date: 2026-12-29

## Context

Every page and session belongs to a tenant at `/t/<slug>` ([ADR 0002](0002-tenancy-and-keys.md)). A user who does not know that address cannot sign in. All tenants share one `RP_ID` ([ADR 0001](0001-rp-id.md)), so a browser already offers passkeys from every tenant together, and all passkeys are created as discoverable.

## Decision

- `/login` and `POST /api/v1/login/{options,verify}` sign a user in without a tenant. The passkey decides the tenant.
- The account is found by credential ID and user handle together, never by credential ID alone. Credential IDs are unique only inside a tenant. User handles are random and made by the server.
- The assertion checks, suspension check and session creation are the same code as the tenant sign-in. The result is an ordinary session for one tenant, with its cookie limited to `/t/<slug>`.
- Challenges for this route live in their own table, `login_challenges`, because a tenant challenge must belong to a tenant.
- The tenant is named only after a valid assertion from an active account. All other failures get one answer.
- New passkeys carry the tenant name in their label.
- Apps keep using the tenant's own sign-in page. The neutral page never returns to an app.

## Alternatives

- **Ask for the organization name first.** No new route, but users often do not know the short name, and the answer shows which tenants exist.
- **Look up tenants by email.** Shows where a person has accounts, unless an email is sent each time.
- **One account across tenants.** Would change the whole tenancy model.
- **Make `tenant_id` optional in the existing challenge table.** SQLite would need the table rebuilt, and every existing check would have to handle a missing tenant.

## Consequences

- This is the one route that searches credentials across tenants. It must keep matching on both values.
- A user with the same username in several tenants sees similar entries for passkeys created before this change.
- The rate limit on this route is per IP address across all tenants, so a large shared network can reach it sooner than on a tenant page.
- Recovery and enrollment still need the tenant's address.
- This ADR does not claim AAL2 compliance.
