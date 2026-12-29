// Mirrors validRedirectUri in src/worker/admin/services.ts. Keep the two in sync.
export function validRedirectUri(value: string): boolean {
  if (value.length > 2048 || /[\s\p{Cc}\\*#]/u.test(value) || !/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    const authority = value.slice(value.indexOf('//') + 2).split(/[/?#]/, 1)[0];
    return authority.length > 0 && !authority.includes('@') && !url.username && !url.password &&
      (url.protocol === 'https:' || (url.protocol === 'http:' &&
        /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(authority)));
  } catch {
    return false;
  }
}

export const REDIRECT_URI_ERROR =
  'Redirect URI must use https, except for localhost, 127.0.0.1 and [::1], which may use http. It cannot contain credentials, wildcards, spaces or a fragment.';
