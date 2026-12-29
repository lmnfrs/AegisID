import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type DefaultTheme, type MarkdownOptions, type Plugin } from "vitepress";

const docsDir = fileURLToPath(new URL("../../docs", import.meta.url));
const repository = "https://github.com/lmnfrs/AegisID";

// The pages live outside this package, so `vue` is not found from their folder. Resolve it as VitePress does.
const resolveVueForDocs: Plugin = {
	name: "resolve-vue-for-docs",
	enforce: "pre",
	resolveId(source, importer) {
		if (!importer?.startsWith(`${docsDir}/`) || !/^vue($|\/)/.test(source)) return null;
		return this.resolve(source, fileURLToPath(import.meta.resolve("vitepress")), { skipSelf: true });
	},
};

// Heading anchors as GitHub makes them, so one `#anchor` works on GitHub and on the site.
const slugify = (heading: string) =>
	heading
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
		.replace(/ /g, "-");

// README.md is served as the index page of its folder, so point links to it there.
const readmeLinks: NonNullable<MarkdownOptions["config"]> = (md) => {
	md.core.ruler.push("readme-links", (state) => {
		for (const token of state.tokens.flatMap((block) => block.children ?? [])) {
			const href = token.type === "link_open" ? token.attrGet("href") : null;
			if (href && !/^[a-z][a-z+.-]*:/i.test(href)) {
				token.attrSet("href", href.replace(/(^|\/)README\.md(?=$|[?#])/, "$1index.md"));
			}
		}
	});
};

// Read from the folder, so a new ADR is listed without editing this file.
const decisions: DefaultTheme.SidebarItem[] = readdirSync(`${docsDir}/adr`)
	.filter((file) => file.endsWith(".md"))
	.sort()
	.map((file) => {
		const title = /^# (.+)$/m.exec(readFileSync(`${docsDir}/adr/${file}`, "utf8"))?.[1] ?? file;
		return { text: title.replace(/`/g, ""), link: `/adr/${file.replace(/\.md$/, "")}` };
	});

export default defineConfig({
	title: "AegisID Docs",
	description: "Documentation for AegisID, a self-hosted OpenID Connect identity provider with passkey-only login.",
	lang: "en-US",
	srcDir: "../docs",
	cleanUrls: true,
	rewrites: (id) => id.replace(/(^|\/)README\.md$/, "$1index.md"),
	head: [["link", { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" }]],
	markdown: {
		anchor: { slugify },
		headers: { slugify },
		toc: { slugify },
		config: readmeLinks,
	},
	vite: {
		plugins: [resolveVueForDocs],
		// VitePress would look for `public` inside the source folder.
		publicDir: fileURLToPath(new URL("../public", import.meta.url)),
	},
	themeConfig: {
		logo: { light: "/logo-light.png", dark: "/logo-dark.png", alt: "AegisID" },
		siteTitle: "Docs",
		nav: [{ text: "Connect your app", link: "/guides/connect-an-app" }],
		socialLinks: [{ icon: "github", link: repository }],
		search: { provider: "local" },
		outline: [2, 3],
		editLink: { pattern: `${repository}/edit/master/docs/:path`, text: "Edit this page on GitHub" },
		sidebar: [
			{ text: "Overview", link: "/" },
			{
				text: "Guides",
				items: [{ text: "Connect your app", link: "/guides/connect-an-app" }],
			},
			{
				text: "API",
				collapsed: false,
				items: [
					{ text: "Health", link: "/api/v1/health" },
					{ text: "Login", link: "/api/v1/login/" },
					{ text: "Enrollment", link: "/api/v1/enroll/" },
					{ text: "Recovery", link: "/api/v1/recover/" },
					{ text: "Dashboard", link: "/api/v1/dash/" },
					{ text: "Step-up", link: "/api/v1/dash/stepup" },
					{ text: "Admin", link: "/api/v1/admin/" },
					{ text: "OIDC overview", link: "/api/v1/oidc/" },
					{ text: "OIDC discovery", link: "/api/v1/oidc/discovery" },
					{ text: "OIDC authorization", link: "/api/v1/oidc/authorize" },
					{ text: "OIDC token exchange", link: "/api/v1/oidc/token" },
					{ text: "OIDC UserInfo", link: "/api/v1/oidc/userinfo" },
					{ text: "JWKS", link: "/api/v1/oidc/jwks" },
				],
			},
			{
				text: "Development endpoints",
				collapsed: true,
				items: [
					{ text: "Dev tenants", link: "/api/dev/tenants" },
					{ text: "Dev tokens", link: "/api/dev/token" },
					{ text: "Dev passkeys", link: "/api/dev/passkeys" },
					{ text: "Dev email", link: "/api/dev/email" },
				],
			},
			{ text: "Design decisions", collapsed: true, items: decisions },
		],
	},
});
