import { bindings, defineConfig, triggers } from "cf/config";

/**
 * Secrets are declared as bindings so `Env` is typed; values come from `.dev.vars` locally and from
 * `cf workers secrets update <NAME>` in production and previews. Never commit values.
 * @see https://developers.cloudflare.com/workers/configuration/secrets/
 */
const secrets = {
	JWT_PRIVATE_JWK: bindings.secret(),
	TOTP_ENC_KEY: bindings.secret(),
	TURNSTILE_SECRET: bindings.secret(),
};

export default defineConfig((ctx) => {
	if (ctx.isPreview) {
		return {
			worker: {
				name: "aegisid",
				compatibilityDate: "2026-10-12",
				entrypoint: "src/worker/index.ts",
				workersDev: false,
				// Off: workers.dev addresses are not behind Cloudflare Access and would reach the live database.
				previewUrls: false,
				// No cron trigger on purpose: previews share the production database, so a second trigger would only repeat the work.
				observability: {
					enabled: true,
					logs: {
						enabled: true,
						headSamplingRate: 1,
						invocationLogs: true,
						persist: true,
					},
					traces: {
						enabled: true,
						headSamplingRate: 1,
						persist: true,
					},
				},
				assets: {
					notFoundHandling: "single-page-application",
					runWorkerFirst: [
						"/t/*/api/*",
						"/t/*/.well-known/*",
						"/healthz",
						"/api/v1/login/*",
						"/api/v1/dev/*",
					],
				},
				env: {
					RP_ID: bindings.text("aegis.lmnfrs.org"),
					RP_NAME: bindings.text("AegisID (preview)"),
					RP_ORIGIN: bindings.text("https://*.aegis.lmnfrs.org"),
					TURNSTILE_HOSTNAMES: bindings.text("*.aegis.lmnfrs.org"),
					// Same database as production: previews read and write live data.
					DB: bindings.d1({
						id: "6b492111-7b13-44a4-b4fa-7ee471ae7686",
					}),
					EMAIL: bindings.sendEmail({
						dev: {
							remote: true,
						},
					}),
					...secrets,
					AUTH_LIMITER: bindings.rateLimit({
						namespace: "1002",
						simple: {
							limit: 10,
							period: 60,
						},
					}),
				},
			},
		};
	}
	return {
		worker: {
			name: "aegisid",
			compatibilityDate: "2026-10-12",
			entrypoint: "src/worker/index.ts",
			workersDev: false,
			// Off: workers.dev addresses are not behind Cloudflare Access and would reach the live database.
			previewUrls: false,
			// Daily cleanup of IP addresses and user agents older than 90 days (ADR 0013).
			triggers: [triggers.scheduled({ schedule: "17 3 * * *" })],
			observability: {
				enabled: true,
				logs: {
					enabled: true,
					headSamplingRate: 1,
					invocationLogs: true,
					persist: true,
				},
				traces: {
					enabled: true,
					headSamplingRate: 1,
					persist: true,
				},
			},
			assets: {
				notFoundHandling: "single-page-application",
				runWorkerFirst: [
					"/t/*/api/*",
					"/t/*/.well-known/*",
					"/healthz",
					"/api/v1/login/*",
					"/api/v1/dev/*",
				],
			},
			env: {
				RP_ID: bindings.text("aegis.lmnfrs.org"),
				RP_NAME: bindings.text("AegisID"),
				RP_ORIGIN: bindings.text("https://aegis.lmnfrs.org"),
				TURNSTILE_HOSTNAMES: bindings.text("aegis.lmnfrs.org"),
				DB: bindings.d1({
					id: "6b492111-7b13-44a4-b4fa-7ee471ae7686",
				}),
				EMAIL: bindings.sendEmail({
					dev: {
						remote: true,
					},
				}),
				...secrets,
				AUTH_LIMITER: bindings.rateLimit({
					namespace: "1001",
					simple: {
						limit: 10,
						period: 60,
					},
				}),
			},
		},
	};
});
