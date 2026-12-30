# Design

## Context

- `POST /admin/users/:id/invitation` in `src/worker/admin/enrollment.ts` replaces the user's invitation row, records `user_invited` and then sends the email. If the email fails it returns `502` and the admin sends again.
- `POST /admin/users/status` in `src/worker/admin/accounts.ts` is the pattern for a bulk admin route: 1 to 50 distinct IDs, step-up, and `404` if any ID is not in the tenant.
- `AdminUsers.tsx` already has the checkboxes, the bulk bar and the count of eligible pending users. Selection is kept across table pages.
- Cloudflare limits, checked on 2026-12-30: a D1 `batch()` counts as one query. A Worker can wait on six connections at once. Email Service has a daily quota and burst limits per account and zone, without published numbers.

## Goals / Non-Goals

**Goals:** one request, one step-up and one confirmation per group, with an honest result for each user.

**Non-Goals:** a queue or background job. Fifty emails fit in one request.

## Decisions

**1. A new bulk route.** Calling the single route in a loop from the browser would hit the rate limit after 10 users and could stop halfway if the tab is closed. The single route stays for the drawer.

**2. Check the whole list first.** An ID outside the tenant refuses the request with `404`, as bulk status does. A known user who cannot be invited is skipped, because someone may finish enrollment between loading the page and sending. The check for unknown IDs is a separate query before the batch. User rows are not deleted by any route, so nothing can change in between that matters.

**3. One batch for the database, then the emails.** Each user gets a random token. One D1 batch holds the same conditional replace and audit statements as the single route, once per user. The rows returned decide who was eligible. Emails go only to those users, so nobody is emailed a link that was not stored.

**4. Shared code with the single route.** The statements and the email text move into helpers that both routes use, so eligibility, lifetime and wording cannot drift apart. The ID list check in `accounts.ts` is exported and reused.

**5. Five emails at a time.** This stays below six open connections and limits bursts. Each result is caught on its own. A failure is logged without the address or the link.

**6. `200` with three lists.** The response is `{ ok, sent, failed, skipped, expiresAt }`, with user IDs in the lists. A partial result is normal, so an error status would hide the emails that did go out.

**7. A failed email keeps its new invitation row.** This matches the single route. The earlier link has already stopped working, and sending again replaces the row. The `user_invited` event is also kept.

**8. Selecting one pending user keeps the current dialog.** Two or more open the bulk dialog, modeled on `BulkSuspendDialog`.

There is no migration. The path matches the existing `/t/*/api/*` entry in `runWorkerFirst`, so `cloudflare.config.ts` does not change. ADR 0010 gets a dated note, because its decision stands and only the "disabled at first" consequence changes.

## Risks / Trade-offs

- [One confirmation covers up to 50 people] → The dialog lists every name and address. An admin can still confirm without checking each person. This was chosen over one checkbox per user.
- [A stolen admin session sends many invitations] → Step-up is required, links go only to the stored addresses, and every invitation is audited.
- [The email quota runs out partway] → Those users are reported as failed and stay selected. Their earlier links no longer work until the admin sends again.
- [The connection drops while sending] → The admin sees an error although some emails were sent. Sending again is safe, and only the newest link works.
- [Many people enroll from one office at once] → The enrollment steps are still limited to 10 requests per minute per tenant and IP address, about two people per minute. ADR 0010 accepts this, but bulk sending makes it more likely.
- [No test runner in the repo] → A script against a throwaway database covers the Worker scenarios.

## Migration Plan

Deploy the Worker and SPA together. To roll back, deploy the previous version. No data changes.
