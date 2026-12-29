# Proposal

## Why

Settings and Contact Us show one fixed sentence each. The tenant menu can only ever list the current tenant. Users see their recovery email in the portal but cannot set or change it there, although the API exists.

## What Changes

- **Contact Us** shows a support email, phone number, web link and note that a tenant admin enters.
- **Settings** holds the theme choice.
- **Tenant menu** lists the tenants signed in to on this browser, and links to each.
- **Profile** lets users set or change their recovery email, using the existing API.

In scope: `BR-02`, `BR-12`, `BR-16`, `BR-17`, `US-U04` (`AC-U04.4`), and new `US-U09` (`AC-U09.1`, `AC-U09.2`) and `US-A06` (`AC-A06.1`, `AC-A06.2`).

Out of scope: a list of tenants from the server, theme sync between devices, a contact form, contact details on the sign-in page, and the home page links.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `self-service-portal`: contact details and remembered tenants.
- `admin-management`: editing contact details.
- `audit-logging`: one new event kind.

## Impact

- **Worker:** new `src/worker/dash/contact.ts` and `src/worker/admin/contact.ts`, one event kind.
- **Database:** migration `0018_tenant_contact.sql` adds four nullable columns to `tenants`. It must be applied before the Worker is deployed. Previews use the production database.
- **SPA:** settings and contact pages, tenant menu, profile page.
- **Docs:** API reference, traceability matrix.
- No new binding, secret or dependency.
