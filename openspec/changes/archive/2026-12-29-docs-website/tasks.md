# Tasks

## 1. Site

- [x] 1.1 Add the `docs-site/` package with VitePress, reading from `../docs`; verify that every file in `docs/` becomes a page
- [x] 1.2 Add the sidebar, local search, theme colors and logo
- [x] 1.3 Add the static-only Worker config and security headers; verify that it declares no bindings

## 2. Content

- [x] 2.1 Write "Connect your app"; verify every step against the Worker code
- [x] 2.2 Mark the development endpoint pages as unauthenticated and never for production
- [x] 2.3 Link the site from the main `README.md`
- [x] 2.4 Add `public/_redirects` for `/docs`; verify that `/docs` and a deeper path redirect, and that `/`, `/login` and tenant pages do not

## 3. Checks

- [x] 3.1 Build the site with dead-link checking on
- [x] 3.2 Verify that the main app's install, `pnpm build` and `pnpm lint` still work and that its bundle does not change
- [x] 3.3 Run `openspec validate --all --strict`
- [x] 3.4 Maintainer browser check: navigation, search, phone width, dark theme (confirmed by the maintainer on 2026-12-29)

## Verification record (2026-12-29)

- The site builds with dead-link checking on: 33 pages, all in the sidebar, 1754 internal links checked, none broken.
- The guide's example code signs in against the Worker in a throwaway environment.
- The main app's build output is unchanged except for `_redirects`, and its deploy dry run passes. `pnpm-workspace.yaml` lists `.` as well as `docs-site`, because `cf deploy` otherwise refuses to run in a workspace root.
- The maintainer confirmed the browser check (3.4). `docs.lmnfrs.org` is live, and the Cloudflare build of `aegisid-docs` for `dev` succeeds.

## Workflow follow-up

- The maintainer creates the `aegisid-docs` project and the `docs.lmnfrs.org` domain in Cloudflare.
- Release the `/docs` redirect only after the domain answers.
