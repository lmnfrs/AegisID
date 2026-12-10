/** Best-effort device label from the user agent, shown when naming a new passkey. */
export function guessDeviceName(): string {
  const ua = navigator.userAgent;
  if (ua.includes('Mac OS')) return 'MacBook / iMac';
  if (ua.includes('Windows')) return 'Windows PC';
  if (ua.includes('iPhone')) return 'iPhone';
  if (ua.includes('Android')) return 'Android Device';
  return 'Unknown Device';
}
