// The name a browser shows for a new passkey (ADR 0014). The username comes first, because some
// authenticators cut long names. It is only a label: nothing reads it back.
export function passkeyLabel(username: string, tenantName: string): string {
  return `${username} (${tenantName})`;
}
