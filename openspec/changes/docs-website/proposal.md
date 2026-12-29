# Proposal

## Why

The documentation is Markdown on GitHub. It covers the API and design decisions, but has no search and no starting point for a developer who wants to connect an app.

## What Changes

- A documentation website at `docs.lmnfrs.org`, built with VitePress from the existing `docs/` folder.
- Everything in `docs/` is published, including the development-only endpoints. The repository is already public.
- A new guide, "Connect your app", for developers who add AegisID sign-in to an app.
- A sidebar and built-in search.

In scope: publishing the existing documentation. No `BR-*`, `US-*` or `AC-*` changes, so `skip_specs` is set.

Out of scope: help pages for people signing in, translations, versioned docs, analytics, comments, and any change to the AegisID Worker or SPA.

## Impact

- **New folder:** `docs-site/`, a separate package with its own `vitepress` dependency.
- **New Worker:** `aegisid-docs`, static files only. No database, secret or server code.
- **Docs:** one new guide, and a short site introduction. Existing files stay where they are and still read well on GitHub.
- **Maintainer steps:** create the Worker project and the `docs.lmnfrs.org` domain in Cloudflare.
- Starts after the release PR to `master`.
