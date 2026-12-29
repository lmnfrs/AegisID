# Design

## Scope filter

- `GET /admin/services?scope=<name>` returns apps for which that scope is enabled. It combines with the other filters and the total. Only `openid`, `profile` and `email` are accepted; anything else returns `400`.

## Bulk status

- `POST /admin/services/status` takes `{ clientUuids, status }`: 1 to 50 distinct IDs, and `active` or `disabled`. Guards match the edit route: body limit, `authRateLimit`, `requireStepUp`.
- It follows `POST /admin/users/status` (ADR 0012): if any ID is unknown to the tenant, nothing changes and the answer is `404`. Apps already in the requested state are left alone and get no event.
- One batch writes one `oidc_client_disabled` or `oidc_client_enabled` event per changed app, deletes the unused authorization codes of apps being disabled, and updates the status. Every statement repeats the check that all IDs belong to the tenant.
- IDs are passed as one JSON value, so the number of bound parameters does not grow with the selection.
- The response is `{ ok: true, changed: <number> }`.

## SPA

- Rows are selected by `clientUuid`. The selection is cleared when a filter changes, so hidden apps are never included.
- Enable and Disable open a confirmation dialog that lists the count, explains the effect and uses `useStepUpSubmit`.
- The dialog refuses more than 50 selected apps before sending.

## Removed fields

- They were never sent to the server, so nothing stored is affected.
