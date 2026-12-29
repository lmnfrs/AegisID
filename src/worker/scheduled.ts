import { errorMessage } from "./lib/webauthn-db";

const RETENTION_MS = 90 * 86_400_000;

// Daily cron (ADR 0013). Clears IP addresses and user agents older than 90 days; the events stay.
export async function clearOldRequestDetails(db: D1Database, now: number): Promise<void> {
  try {
    const result = await db
      .prepare(
        "UPDATE activity_events SET ip_address = NULL, user_agent = NULL " +
          "WHERE created_at < ? AND (ip_address IS NOT NULL OR user_agent IS NOT NULL)",
      )
      .bind(now - RETENTION_MS)
      .run();
    console.log(JSON.stringify({ msg: "old request details cleared", count: result.meta.changes }));
  } catch (error) {
    console.error(JSON.stringify({ msg: "old request details clear failed", error: errorMessage(error) }));
    throw error;
  }
}
