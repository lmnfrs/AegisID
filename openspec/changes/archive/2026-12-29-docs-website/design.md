# Design

## Layout

- `docs-site/` holds only the VitePress config, theme colors and Worker config. Its source folder is `../docs`, so there is one copy of every page.
- `README.md` files are served as the index page of their folder through VitePress `rewrites`. They are not renamed, because GitHub and many links depend on them.
- It is a pnpm workspace package. It uses the stable VitePress 1.x release, which brings its own Vite version, separate from the app's.

## Hosting

- A second Worker, `aegisid-docs`, serves the built files as static assets from the `master` branch.
- The domain is `docs.lmnfrs.org`, not a name under `aegis.lmnfrs.org`. Passkeys are bound to `aegis.lmnfrs.org`, and any subdomain of it can ask for them. The docs must not share a domain or an origin with sign-in.
- The Worker has no bindings. A `_headers` file sets `X-Content-Type-Options`, `Referrer-Policy` and a ban on framing.
- Search is VitePress local search. It needs no outside service, so nothing a reader types leaves the browser.

## Redirect from the sign-in site

- `public/_redirects` in the main app sends `/docs` to `https://docs.lmnfrs.org/` and `/docs/*` to the same path there. Workers static assets apply this file, so no Worker code or `runWorkerFirst` entry is needed.
- It uses status `302`, so browsers do not remember it for good if the address changes.
- The targets are fixed, so it cannot be used to send people to another site.
- It is released only after `docs.lmnfrs.org` answers. Until then, `/docs` shows the not-found page.

## Content

- Sidebar groups: Guides, API, Development endpoints, Design decisions.
- Development endpoints are published and marked as unauthenticated and never enabled in production.
- "Connect your app" covers registering the app, PKCE, authorize, token, ID token checks, UserInfo, scopes, and what is missing: `nonce`, app-initiated logout and client secrets. It must not claim OIDC conformance or AAL2 compliance.
- The build fails on dead links. The check is not switched off.

## Alternatives

- **Nextra.** Needs Next.js, a second framework to maintain.
- **Serve the pages at `aegis.lmnfrs.org/docs`.** A compromised docs script would run on the same origin as sessions and passkeys, even from a separate Worker. The redirect gives the same short address without that risk.
- **Cloudflare Pages.** Works, but the project already uses Workers and Workers Builds.
