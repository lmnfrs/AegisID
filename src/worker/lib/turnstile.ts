import type { MiddlewareHandler } from "hono";

// Verifies the Cloudflare Turnstile token that the browser sends in the `cf-turnstile-response`
// header. Bot-friction layer on top of authRateLimit, not authentication. See
// docs/adr/0007-turnstile-bot-protection.md.
//
// Fails closed: a missing secret or hostname list, a network error, a non-2xx or non-JSON answer,
// or any mismatch (success, action, hostname) rejects the request with 403. The token, the secret
// and the response body are never logged.
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const SITEVERIFY_TIMEOUT_MS = 10_000;
const TOKEN_MAX_LENGTH = 2048;
const HOSTNAME_LABEL = /^[a-z0-9-]{1,63}$/;
const FAILURE = { ok: false, error: "Verification failed" };

function logFailure(msg: string, fields: Record<string, unknown>): void {
  console.error(JSON.stringify({ msg, ...fields }));
}

// Exact match, or `*.example.org` which matches exactly one DNS label before the suffix.
function hostnameAllowed(hostname: string, entries: string[]): boolean {
  for (const entry of entries) {
    if (entry === hostname) return true;
    if (entry.startsWith("*.")) {
      const suffix = entry.slice(1);
      if (hostname.endsWith(suffix) && HOSTNAME_LABEL.test(hostname.slice(0, -suffix.length))) {
        return true;
      }
    }
  }
  return false;
}

// Path generic is `any` so the middleware fits any route literal; the action is fixed per call.
// oxlint-disable-next-line typescript/no-explicit-any
export function requireTurnstile(action: string): MiddlewareHandler<{ Bindings: Env }, any> {
  return async (c, next) => {
    const token = c.req.header("cf-turnstile-response");
    if (!token || token.length > TOKEN_MAX_LENGTH) {
      return c.json(FAILURE, 403);
    }

    const secret = c.env.TURNSTILE_SECRET;
    if (!secret) {
      logFailure("turnstile secret missing", { action });
      return c.json(FAILURE, 403);
    }

    const entries = (c.env.TURNSTILE_HOSTNAMES ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "");
    if (entries.length === 0) {
      logFailure("turnstile hostnames missing", { action });
      return c.json(FAILURE, 403);
    }

    const form = new URLSearchParams({ secret, response: token });
    const ip = c.req.header("cf-connecting-ip");
    if (ip) form.set("remoteip", ip);

    let result: unknown;
    try {
      const res = await fetch(SITEVERIFY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
        signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
      });
      if (!res.ok) {
        logFailure("turnstile siteverify returned an error status", { action, status: res.status });
        return c.json(FAILURE, 403);
      }
      result = await res.json();
    } catch (error) {
      logFailure("turnstile siteverify failed", {
        action,
        error: error instanceof Error ? error.name : "unknown",
      });
      return c.json(FAILURE, 403);
    }

    const body = (typeof result === "object" && result !== null ? result : {}) as Record<
      string,
      unknown
    >;
    const hostname = typeof body.hostname === "string" ? body.hostname : "";
    if (
      body.success !== true ||
      body.action !== action ||
      hostname === "" ||
      !hostnameAllowed(hostname, entries)
    ) {
      const codes = Array.isArray(body["error-codes"])
        ? body["error-codes"].filter((code): code is string => typeof code === "string")
        : [];
      logFailure("turnstile verification rejected", {
        action,
        hostname,
        responseAction: typeof body.action === "string" ? body.action : null,
        errorCodes: codes,
      });
      return c.json(FAILURE, 403);
    }

    await next();
  };
}
