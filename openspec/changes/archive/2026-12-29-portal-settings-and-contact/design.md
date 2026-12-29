# Design

## Contact details

- Four nullable columns on `tenants`: `contact_email`, `contact_phone`, `contact_url`, `contact_note`.
- `GET /dash/contact` returns `{ ok, contact: { email, phone, url, note } }` for the session's tenant. Any signed-in user can read it.
- `PUT /admin/contact` replaces all four. All four keys are required; `null` or an empty string clears a value. Guards: body limit 8 KiB, `authRateLimit`, `requireStepUp`. Contact details need step-up because a stolen admin cookie could otherwise send users to a fake support address.
- Validation: email as elsewhere in the Worker; phone `+`, digits, spaces and `().-`, 3 to 32 characters; link `https:` only, without credentials, at most 2048 characters; note plain text, at most 500 characters, line breaks allowed, no other control characters.
- The event `tenant_contact_updated` and the update run in one batch. The event is inserted only if a stored value differs, and the update depends on that event. The response has `changed`. Of two admins saving at once, the later one wins.
- The SPA renders the note as text and the link with `rel="noopener noreferrer"`. Without details, the page says to contact the administrator.

## Remembered tenants

- Accounts and session cookies are separate per tenant, so the server cannot tell which other tenants a person uses. Matching accounts by email would cross that boundary.
- The SPA stores the slug and name in `localStorage` after the server confirms a session. At most 20 entries, most recent first. Stored data is validated when read, and slugs must match the server's slug rule.
- Choosing a tenant opens its portal, where the session check runs as usual. Each entry except the current one can be removed.
- The list holds no user name, token or role. Anyone using the same browser profile can see it. It never grants access.

## Settings

- The theme choice uses the existing theme context. The switch in the top bar stays.

## Recovery email

- A dialog on the profile page posts to `POST /dash/email` through `useStepUpSubmit`. The address changes only when the emailed link is used, and the dialog says so.
