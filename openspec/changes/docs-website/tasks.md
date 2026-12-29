# Tasks

## 1. Site

- [ ] 1.1 Add the `docs-site/` package with VitePress, reading from `../docs`; verify that every file in `docs/` becomes a page
- [ ] 1.2 Add the sidebar, local search, theme colors and logo
- [ ] 1.3 Add the static-only Worker config and security headers; verify that it declares no bindings

## 2. Content

- [ ] 2.1 Write "Connect your app"; verify every step against the Worker code
- [ ] 2.2 Mark the development endpoint pages as unauthenticated and never for production
- [ ] 2.3 Link the site from the main `README.md`

- [ ] 2.4 Add `public/_redirects` for `/docs`; verify that `/docs` and a deeper path redirect, and that `/`, `/login` and tenant pages do not

## 3. Checks

- [ ] 3.1 Build the site with dead-link checking on
- [ ] 3.2 Verify that the main app's install, `pnpm build` and `pnpm lint` still work and that its bundle does not change
- [ ] 3.3 Run `openspec validate --all --strict`
- [ ] 3.4 Maintainer browser check: navigation, search, phone width, dark theme

## Workflow follow-up

- The maintainer creates the `aegisid-docs` project and the `docs.lmnfrs.org` domain in Cloudflare.
- Release the `/docs` redirect only after the domain answers.
