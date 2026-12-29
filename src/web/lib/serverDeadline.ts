// The server's expiry is epoch ms on the server clock. Shift it by the server's Date header so a wrong
// client clock does not shorten or extend the countdown. receivedAt is the client clock captured as soon
// as the response arrived, before the body is read.
export function clientDeadlineFromServer(
  serverDateHeader: string | null,
  expiresAt: number,
  receivedAt: number,
): number {
  const serverNow = Date.parse(serverDateHeader ?? '');
  return Number.isFinite(serverNow) ? receivedAt + (expiresAt - serverNow) : expiresAt;
}
