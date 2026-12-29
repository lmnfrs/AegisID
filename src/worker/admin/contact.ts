import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { authRateLimit } from "../lib/ratelimit";
import { requestDetails } from "../lib/request-details";
import { requireStepUp } from "../lib/stepup";
import { errorMessage } from "../lib/webauthn-db";
import { parseEmail } from "../recover/shared";

export const contact = new Hono<{ Bindings: Env }>();

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" } as const;
const CONTACT_KEYS = ["email", "phone", "url", "note"];
const PHONE_PATTERN = /^[+0-9 ().-]{3,32}$/;
const EMAIL_ERROR = "Email must be a valid address";
const PHONE_ERROR = "Phone must be 3 to 32 characters: digits, spaces, +, (), . or -";
const URL_ERROR = "URL must be an HTTPS URL without spaces, backslashes or credentials, up to 2048 characters";
const NOTE_ERROR = "Note must be 500 characters or fewer, without control characters";

// Same technique as validRedirectUri in admin/services.ts, but HTTPS only.
function validContactUrl(value: string): boolean {
  if (value.length > 2048 || /[\s\p{Cc}\\]/u.test(value) || !/^https:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    const authority = value.slice(value.indexOf("//") + 2).split(/[/?#]/, 1)[0];
    return authority.length > 0 && !authority.includes("@") && !url.username && !url.password &&
      url.protocol === "https:";
  } catch {
    return false;
  }
}

// Trimmed text, or null when nothing is left.
function trimmed(value: string | null): string | null {
  return value?.trim() || null;
}

// Tenant Contact Us details. Admin only, with a step-up passkey check.
contact.put("/contact", bodyLimit({
  maxSize: 8192,
  onError: (c) => c.json({ ok: false, error: "Request body is too large" }, 413, NO_STORE),
}), authRateLimit, requireStepUp, async (c) => {
  const input: unknown = await c.req.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return c.json({ ok: false, error: "Expected a JSON object" }, 400, NO_STORE);
  }
  const fields = input as Record<string, unknown>;
  const keys = Object.keys(fields);
  if (keys.length !== CONTACT_KEYS.length || CONTACT_KEYS.some((key) => !keys.includes(key)) ||
    !CONTACT_KEYS.every((key) => fields[key] === null || typeof fields[key] === "string")) {
    return c.json({ ok: false, error: "Provide email, phone, url and note as text or null" }, 400, NO_STORE);
  }
  const raw = fields as Record<"email" | "phone" | "url" | "note", string | null>;

  const emailInput = trimmed(raw.email);
  const email = emailInput === null ? null : parseEmail(emailInput);
  if (emailInput !== null && email === null) {
    return c.json({ ok: false, error: EMAIL_ERROR }, 400, NO_STORE);
  }
  const phone = trimmed(raw.phone);
  if (phone !== null && !PHONE_PATTERN.test(phone)) {
    return c.json({ ok: false, error: PHONE_ERROR }, 400, NO_STORE);
  }
  const url = trimmed(raw.url);
  if (url !== null && !validContactUrl(url)) {
    return c.json({ ok: false, error: URL_ERROR }, 400, NO_STORE);
  }
  const note = trimmed(raw.note?.replace(/\r\n/g, "\n") ?? null);
  if (note !== null && (note.length > 500 || /\p{Cc}/u.test(note.replace(/\n/g, "")))) {
    return c.json({ ok: false, error: NOTE_ERROR }, 400, NO_STORE);
  }

  const { tenantId, userId, username } = c.get("session");
  const { ip, userAgent } = requestDetails(c);
  const eventId = crypto.randomUUID();
  const createdAt = Date.now();
  const db = c.env.DB;
  try {
    // The event is written only when a value changes; the update needs that event to exist.
    // The event never holds the contact values.
    const results = await db.batch([
      db.prepare(
        "INSERT INTO activity_events (id, tenant_id, actor_user_id, actor_name, kind, created_at, ip_address, user_agent) " +
          "SELECT ?, id, ?, ?, 'tenant_contact_updated', ?, ?, ? FROM tenants WHERE id = ? AND " +
          "(contact_email IS NOT ? OR contact_phone IS NOT ? OR contact_url IS NOT ? OR contact_note IS NOT ?)",
      ).bind(eventId, userId, username, createdAt, ip, userAgent, tenantId, email, phone, url, note),
      db.prepare(
        "UPDATE tenants SET contact_email = ?, contact_phone = ?, contact_url = ?, contact_note = ? " +
          "WHERE id = ? AND EXISTS (SELECT 1 FROM activity_events WHERE tenant_id = ? AND id = ?)",
      ).bind(email, phone, url, note, tenantId, tenantId, eventId),
    ]);
    return c.json(
      { ok: true, changed: results[0].meta.changes === 1, contact: { email, phone, url, note } },
      200,
      NO_STORE,
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "contact update failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, NO_STORE);
  }
});
