import { defineConfig } from "cf/config";

/**
 * The documentation website: static files only, with no server code, bindings or secrets.
 * Build with `pnpm build`, then deploy the output with `pnpm exec cf deploy .vitepress/dist`.
 */
export default defineConfig((ctx) => ({
	worker: {
		name: "aegisid-docs",
		compatibilityDate: "2026-10-12",
		workersDev: false,
		// Never a name under aegis.lmnfrs.org: passkeys are bound to that domain.
		domains: ctx.isPreview ? [] : ["docs.lmnfrs.org"],
		assets: {
			notFoundHandling: "404-page",
		},
	},
}));
