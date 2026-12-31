# Docs

AegisID is a self-hosted, multi-tenant OpenID Connect identity provider with passkey-only login. It is in early development, is not production-ready, and has not been security-audited. The documentation website is at [docs.lmnfrs.org](https://docs.lmnfrs.org).

To add AegisID to your app, see [Connect your app](guides/connect-an-app.md).

This directory holds the project's design records: Architecture Decision Records (ADRs) under `adr/`, in Michael Nygard's format. They record decisions that are hard to reverse, such as RP ID, tenancy and key formats, and the context and trade-offs behind them. Each ADR states whether it is Accepted or Proposed, and an Accepted ADR is the reference for why the code is the way it is.

| Number | Title | Status | Link |
| --- | --- | --- | --- |
| 0001 | WebAuthn RP ID and origins | Accepted | [adr/0001-rp-id.md](adr/0001-rp-id.md) |
| 0002 | Path-based tenancy and UUID keys | Accepted | [adr/0002-tenancy-and-keys.md](adr/0002-tenancy-and-keys.md) |
| 0003 | Where OIDC endpoints live | Accepted | [adr/0003-oidc-endpoint-paths.md](adr/0003-oidc-endpoint-paths.md) |
| 0004 | Access token format and signing | Accepted | [adr/0004-access-token-signing.md](adr/0004-access-token-signing.md) |
| 0005 | Rate limiting public passkey routes | Accepted | [adr/0005-rate-limiting.md](adr/0005-rate-limiting.md) |
| 0006 | Email recovery with TOTP | Accepted | [adr/0006-email-recovery.md](adr/0006-email-recovery.md) |
| 0007 | Turnstile bot protection on public auth routes | Accepted | [adr/0007-turnstile-bot-protection.md](adr/0007-turnstile-bot-protection.md) |
| 0008 | PKCE and browser sessions for the authorization code flow | Accepted | [adr/0008-pkce-and-sessions.md](adr/0008-pkce-and-sessions.md) |
| 0009 | Passkey management for signed-in users | Accepted | [adr/0009-passkey-management.md](adr/0009-passkey-management.md) |
| 0010 | Enrollment by admin invitation | Accepted | [adr/0010-enrollment-invitations.md](adr/0010-enrollment-invitations.md) |
| 0011 | Assisted recovery by an administrator | Accepted | [adr/0011-assisted-recovery.md](adr/0011-assisted-recovery.md) |
| 0012 | Account suspension and role changes | Accepted | [adr/0012-suspension-and-roles.md](adr/0012-suspension-and-roles.md) |
| 0013 | IP address and user agent in the audit log | Accepted | [adr/0013-audit-request-details.md](adr/0013-audit-request-details.md) |
| 0014 | Tenant-neutral sign-in | Accepted | [adr/0014-tenant-neutral-sign-in.md](adr/0014-tenant-neutral-sign-in.md) |
| 0015 | Assisted recovery requests | Accepted | [adr/0015-assisted-recovery-requests.md](adr/0015-assisted-recovery-requests.md) |

## API reference

The reference follows the Worker modules. Replace `:slug` with the tenant slug. The tenant-neutral login routes have no `:slug`. See the [OIDC overview](api/v1/oidc/README.md) for the full sign-in flow.

### Production endpoints

| Method | Path | Reference |
| --- | --- | --- |
| GET | `/healthz` | [Health](api/v1/health.md) |
| GET | `/t/:slug/api/v1/health` | [Health](api/v1/health.md) |
| POST | `/t/:slug/api/v1/login/options` | [Login](api/v1/login/README.md) |
| POST | `/t/:slug/api/v1/login/verify` | [Login](api/v1/login/README.md) |
| POST | `/t/:slug/api/v1/login/logout` | [Login](api/v1/login/README.md) |
| POST | `/api/v1/login/options` | [Tenant-neutral sign-in](api/v1/login/README.md#post-apiv1loginoptions) |
| POST | `/api/v1/login/verify` | [Tenant-neutral sign-in](api/v1/login/README.md#post-apiv1loginverify) |
| POST | `/t/:slug/api/v1/enroll/start` | [Enrollment](api/v1/enroll/README.md) |
| POST | `/t/:slug/api/v1/enroll/passkey/options` | [Enrollment](api/v1/enroll/README.md) |
| POST | `/t/:slug/api/v1/enroll/passkey/verify` | [Enrollment](api/v1/enroll/README.md) |
| POST | `/t/:slug/api/v1/enroll/complete` | [Enrollment](api/v1/enroll/README.md) |
| POST | `/t/:slug/api/v1/recover/request` | [Recovery](api/v1/recover/README.md) |
| POST | `/t/:slug/api/v1/recover` | [Recovery](api/v1/recover/README.md) |
| POST | `/t/:slug/api/v1/recover/assisted` | [Recovery](api/v1/recover/README.md#post-tslugapiv1recoverassisted) |
| POST | `/t/:slug/api/v1/recover/assisted/request` | [Recovery](api/v1/recover/README.md#post-tslugapiv1recoverassistedrequest) |
| POST | `/t/:slug/api/v1/recover/passkey/options` | [Recovery](api/v1/recover/README.md#post-tslugapiv1recoverpasskeyoptions) |
| POST | `/t/:slug/api/v1/recover/passkey/verify` | [Recovery](api/v1/recover/README.md#post-tslugapiv1recoverpasskeyverify) |
| POST | `/t/:slug/api/v1/email/verify` | [Recovery](api/v1/recover/README.md) |
| GET | `/t/:slug/api/v1/dash/me` | [Dashboard](api/v1/dash/README.md) |
| GET | `/t/:slug/api/v1/dash/activity` | [Personal activity](api/v1/dash/README.md#activity-log) |
| GET | `/t/:slug/api/v1/dash/contact` | [Contact Us details](api/v1/dash/README.md#get-tslugapiv1dashcontact) |
| GET | `/t/:slug/api/v1/dash/passkeys` | [Dashboard](api/v1/dash/README.md) |
| PATCH | `/t/:slug/api/v1/dash/passkeys/:id` | [Dashboard](api/v1/dash/README.md) |
| DELETE | `/t/:slug/api/v1/dash/passkeys/:id` | [Dashboard](api/v1/dash/README.md) |
| POST | `/t/:slug/api/v1/dash/passkeys/register/options` | [Dashboard](api/v1/dash/README.md) |
| POST | `/t/:slug/api/v1/dash/passkeys/register/verify` | [Dashboard](api/v1/dash/README.md) |
| POST | `/t/:slug/api/v1/dash/totp/enroll` | [Dashboard](api/v1/dash/README.md) |
| POST | `/t/:slug/api/v1/dash/totp/confirm` | [Dashboard](api/v1/dash/README.md) |
| POST | `/t/:slug/api/v1/dash/email` | [Dashboard](api/v1/dash/README.md) |
| GET | `/t/:slug/api/v1/dash/stepup` | [Step-up](api/v1/dash/stepup.md) |
| POST | `/t/:slug/api/v1/dash/stepup/options` | [Step-up](api/v1/dash/stepup.md) |
| POST | `/t/:slug/api/v1/dash/stepup/verify` | [Step-up](api/v1/dash/stepup.md) |
| GET | `/t/:slug/api/v1/admin/ping` | [Admin access check](api/v1/admin/README.md#get-tslugapiv1adminping) |
| GET | `/t/:slug/api/v1/admin/users` | [Admin user list](api/v1/admin/README.md#get-tslugapiv1adminusers) |
| POST | `/t/:slug/api/v1/admin/users` | [Create user](api/v1/admin/README.md#post-tslugapiv1adminusers) |
| POST | `/t/:slug/api/v1/admin/users/:id/invitation` | [Enrollment invitation](api/v1/admin/README.md#post-tslugapiv1adminusersidinvitation) |
| POST | `/t/:slug/api/v1/admin/users/invitations` | [Bulk enrollment invitations](api/v1/admin/README.md#post-tslugapiv1adminusersinvitations) |
| POST | `/t/:slug/api/v1/admin/users/status` | [Suspend or reactivate users](api/v1/admin/README.md#post-tslugapiv1adminusersstatus) |
| POST | `/t/:slug/api/v1/admin/users/:id/role` | [Change user role](api/v1/admin/README.md#post-tslugapiv1adminusersidrole) |
| POST | `/t/:slug/api/v1/admin/users/:id/recovery` | [Assisted recovery](api/v1/admin/README.md#post-tslugapiv1adminusersidrecovery) |
| GET | `/t/:slug/api/v1/admin/recoveries` | [Assisted recovery list](api/v1/admin/README.md#get-tslugapiv1adminrecoveries) |
| POST | `/t/:slug/api/v1/admin/recoveries/:id/cancel` | [Cancel assisted recovery](api/v1/admin/README.md#post-tslugapiv1adminrecoveriesidcancel) |
| GET | `/t/:slug/api/v1/admin/recovery-requests` | [Assisted recovery requests](api/v1/admin/README.md#get-tslugapiv1adminrecovery-requests) |
| POST | `/t/:slug/api/v1/admin/recovery-requests/:id/dismiss` | [Dismiss recovery request](api/v1/admin/README.md#post-tslugapiv1adminrecovery-requestsiddismiss) |
| GET | `/t/:slug/api/v1/admin/audit` | [Tenant audit log](api/v1/admin/README.md#audit-log) |
| GET, POST | `/t/:slug/api/v1/admin/services` | [Admin OIDC apps](api/v1/admin/README.md#oidc-apps) |
| PATCH | `/t/:slug/api/v1/admin/services/:clientUuid` | [Edit OIDC app](api/v1/admin/README.md#patch-tslugapiv1adminservicesclientuuid) |
| POST | `/t/:slug/api/v1/admin/services/status` | [Disable or enable OIDC apps](api/v1/admin/README.md#post-tslugapiv1adminservicesstatus) |
| PUT | `/t/:slug/api/v1/admin/contact` | [Contact Us details](api/v1/admin/README.md#put-tslugapiv1admincontact) |
| GET | `/t/:slug/api/v1/oidc/authorize` | [OIDC authorization](api/v1/oidc/authorize.md) |
| POST | `/t/:slug/api/v1/oidc/token` | [OIDC token exchange](api/v1/oidc/token.md) |
| GET, POST | `/t/:slug/api/v1/oidc/userinfo` | [OIDC UserInfo](api/v1/oidc/userinfo.md) |
| GET | `/t/:slug/api/v1/oidc/jwks` | [JWKS](api/v1/oidc/jwks.md) |
| GET | `/t/:slug/.well-known/openid-configuration` | [OIDC discovery](api/v1/oidc/discovery.md) |

### Development-only endpoints

These routes have no authentication. Keep them disabled on public deployments.

| Method | Path | Reference |
| --- | --- | --- |
| GET | `/api/v1/dev/tenants` | [Dev tenants](api/dev/tenants.md) |
| POST | `/api/v1/dev/tenants` | [Dev tenants](api/dev/tenants.md) |
| GET | `/api/v1/dev/tenants/:slug/users` | [Dev tenants](api/dev/tenants.md) |
| POST | `/api/v1/dev/token` | [Dev tokens](api/dev/token.md) |
| POST | `/api/v1/dev/token/verify` | [Dev tokens](api/dev/token.md) |
| POST | `/t/:slug/api/v1/dev/auth/register/options` | [Dev passkeys](api/dev/passkeys.md) |
| POST | `/t/:slug/api/v1/dev/auth/register/verify` | [Dev passkeys](api/dev/passkeys.md) |
| POST | `/t/:slug/api/v1/dev/auth/login/options` | [Dev passkeys](api/dev/passkeys.md) |
| POST | `/t/:slug/api/v1/dev/auth/login/verify` | [Dev passkeys](api/dev/passkeys.md) |
| POST | `/t/:slug/api/v1/email/test` | [Dev email](api/dev/email.md) |

## Adding an ADR

- Use the next free number, zero-padded to four digits, as `adr/NNNN-short-title.md`, and copy the format of an existing ADR.
- Never rewrite an Accepted ADR. To change a decision, write a new ADR and set the old one's Status to `Superseded by NNNN`.
- Update the index table above when you add or change an ADR.
