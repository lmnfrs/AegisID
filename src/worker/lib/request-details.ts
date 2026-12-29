// The request details stored with every audit event (ADR 0013). Every writer of activity_events uses
// this helper.

const IP_MAX = 45;
const USER_AGENT_MAX = 512;
const IP_PATTERN = /^[0-9a-fA-F:.]+$/;

export type RequestDetails = { ip: string | null; userAgent: string | null };

export function requestDetails(c: { req: { header(name: string): string | undefined } }): RequestDetails {
  // Only CF-Connecting-IP. X-Forwarded-For is never read, because a client can set it.
  const address = c.req.header("CF-Connecting-IP") ?? "";
  const ip = address.length <= IP_MAX && IP_PATTERN.test(address) ? address : null;
  // Client-supplied text: never trusted for a decision.
  const userAgent = (c.req.header("User-Agent") ?? "").replace(/\p{Cc}/gu, "").slice(0, USER_AGENT_MAX) || null;
  return { ip, userAgent };
}
