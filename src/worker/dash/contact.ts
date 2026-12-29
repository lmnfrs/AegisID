import { Hono } from "hono";
import { errorMessage } from "../lib/webauthn-db";

export const contact = new Hono<{ Bindings: Env }>();

type ContactRow = {
  contact_email: string | null;
  contact_phone: string | null;
  contact_url: string | null;
  contact_note: string | null;
};

// The tenant's Contact Us details, for any signed-in user of the tenant.
contact.get("/contact", async (c) => {
  const { tenantId } = c.get("session");
  try {
    const row = await c.env.DB.prepare(
      "SELECT contact_email, contact_phone, contact_url, contact_note FROM tenants WHERE id = ?",
    ).bind(tenantId).first<ContactRow>();
    return c.json(
      {
        ok: true,
        contact: {
          email: row?.contact_email ?? null,
          phone: row?.contact_phone ?? null,
          url: row?.contact_url ?? null,
          note: row?.contact_note ?? null,
        },
      },
      200,
      { "Cache-Control": "no-store", Pragma: "no-cache" },
    );
  } catch (error) {
    console.error(JSON.stringify({ msg: "contact read failed", error: errorMessage(error) }));
    return c.json({ ok: false, error: "Server error" }, 500, { "Cache-Control": "no-store", Pragma: "no-cache" });
  }
});
