// Every tenant page lives under /t/:slug. Components rendered outside a slug route (404 page, guards)
// read the slug from the URL instead of from route params.
export function slugFromPathname(pathname: string): string | null {
  const match = pathname.match(/^\/t\/([a-z0-9][a-z0-9-]{0,62})(?:\/|$)/);
  return match ? match[1] : null;
}

export function tenantPathFor(slug: string | null | undefined, path: string): string {
  return slug ? `/t/${encodeURIComponent(slug)}${path}` : '/';
}
