# 0009. Passkey management for signed-in users

- Status: Accepted
- Date: 2026-12-07

## Context

A signed-in user needs to list, rename, revoke and add passkeys. Until now only the list route existed. The dev passkey routes (`/t/:slug/api/v1/dev/auth`) have no authentication and create users by username, so they cannot serve a signed-in user. A cookie session (ADR 0008) lasts 8 hours and is the only thing `requireSession` checks. If adding a passkey needed only the cookie, anyone holding a stolen cookie could register their own authenticator and keep access after the session ended and after the owner changed anything else.

## Decision

Routes, all under the `dash` router (`src/worker/dash/passkeys.ts`), so `requireSession` and its JSON `Content-Type` CSRF guard apply. Every query is scoped by the `tenantId` and `userId` of the session, never by request input.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/passkeys` | List the user's passkeys with id, nickname, transports, `createdAt`, `lastUsedAt`. |
| PATCH | `/passkeys/:id` | Rename. Nickname is trimmed, 1 to 64 characters. |
| DELETE | `/passkeys/:id` | Revoke. |
| POST | `/passkeys/reauth/options` | Authentication options restricted to the user's own credentials. |
| POST | `/passkeys/register/options` | Verify the reauth assertion, then return registration options. |
| POST | `/passkeys/register/verify` | Verify the attestation and store the new credential with its nickname. |

Adding a passkey needs step-up:

- `register/options` requires a fresh assertion from one of the user's existing passkeys, with user verification. The assertion's challenge is single use (`takeChallenge`), bound to the session user, and consumed in that request. The credential used must belong to the session user.
- The registration challenge is bound to the session user and is single use. `excludeCredentials` lists the user's existing credentials.
- Registration options use the user's stored `user_handle` and username. The body carries no username, so a user cannot register a credential for someone else.
- A duplicate credential id returns `409`.

Revoking never removes the last passkey. The check and the delete are one SQL statement (`DELETE ... AND (SELECT COUNT(*) ...) > 1`), so two concurrent revokes cannot leave the user with none. A refused delete returns `409`. An unknown id, or one owned by another user or tenant, returns `404`.

Rate limiting: all write routes and the reauth route use `authRateLimit` (ADR 0005). They do not use `requireTurnstile` (ADR 0007). Turnstile is for public routes. These sit behind a session, and the passkey assertion is a stronger check than a bot challenge.

Responses are `Cache-Control: no-store`. Server errors return a generic message and are logged without request data.

## Consequences

- A stolen cookie cannot add a passkey. It can still rename a passkey or revoke one while another remains.
- Revoking a passkey does not end sessions that were created with it. Sessions do not store the credential id, so this would need a migration. Not built.
- A user who has lost all their passkeys cannot add one here. They use recovery (ADR 0006).
- Adding needs two authenticator prompts, one to confirm and one to create.
- The client no longer derives device names. The UI shows platform or cross-platform from stored `transports`, and "unknown" when there are none.
- No audit trail of add, rename or revoke. Activity and audit events are not persisted yet.
- Not built: revoke confirmation by reauth, a cap on passkeys per user, and a settings list of active sessions.
- This ADR does not claim AAL2 compliance.
