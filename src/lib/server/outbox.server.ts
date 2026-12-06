// Server-only: E-Mail-Warteschlange mit Wiederholung.
// Eine Anfrage wird zuerst gespeichert; Mails laufen danach über diese Warteschlange und dürfen
// scheitern, ohne dass die Anfrage in Gefahr gerät.
import type { DbClient } from "@/lib/server/db";
import { withTimeout } from "@/lib/timeout";

export const MAX_ATTEMPTS = 5;
/** Wartezeit in Minuten nach dem 1., 2., 3., 4. und 5. Fehlversuch. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 240];
/** So lange ist eine Zeile für andere Läufe gesperrt, während sie versendet wird. */
const CLAIM_MINUTES = 10;
const BATCH_SIZE = 50;

export type SendFn = (m: {
  to: string;
  subject: string;
  html: string;
  replyTo?: string | null;
}) => Promise<{ ok: true } | { ok: false; error: string }>;

export type EnqueueInput = {
  companyId: string;
  inquiryId?: string | null;
  to: string;
  subject: string;
  html: string;
  replyTo?: string | null;
};

export function nextAttemptAt(attempts: number, now: Date): Date {
  const idx = Math.min(Math.max(attempts, 1), BACKOFF_MINUTES.length) - 1;
  return new Date(now.getTime() + BACKOFF_MINUTES[idx] * 60_000);
}

/**
 * Reiht eine E-Mail ein. Wirft bei Datenbankfehlern, damit nichts still verschwindet.
 * Schreibt in email_outbox und braucht deshalb den Client mit der Service-Rolle.
 * next_attempt_at kommt aus derselben Uhr wie der Versand (kein Auseinanderlaufen von App- und Datenbankuhr).
 */
export async function enqueueEmail(db: DbClient, e: EnqueueInput, now: Date = new Date()): Promise<string> {
  const { data, error } = await db
    .from("email_outbox")
    .insert({
      company_id: e.companyId,
      inquiry_id: e.inquiryId ?? null,
      to_email: e.to,
      subject: e.subject,
      html: e.html,
      reply_to: e.replyTo ?? null,
      next_attempt_at: now.toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`E-Mail konnte nicht eingereiht werden: ${error?.message ?? "keine Antwort"}`);
  return data.id as string;
}

/**
 * Versendet fällige E-Mails. Wirft nie wegen eines einzelnen Sendefehlers: Fehler werden gezählt,
 * die Zeile bleibt pending (mit Wartezeit) und wird nach MAX_ATTEMPTS als failed markiert.
 */
export async function processOutbox(
  db: DbClient,
  send: SendFn,
  now: Date,
): Promise<{ sent: number; retried: number; failed: number }> {
  const result = { sent: 0, retried: 0, failed: 0 };
  const { data: due, error } = await db
    .from("email_outbox")
    .select("id, company_id, inquiry_id, to_email, subject, html, reply_to, attempts")
    .eq("status", "pending")
    .lte("next_attempt_at", now.toISOString())
    .order("next_attempt_at", { ascending: true })
    .limit(BATCH_SIZE);
  if (error) throw new Error(`E-Mail-Warteschlange nicht lesbar: ${error.message}`);

  for (const row of due ?? []) {
    // Zeile für diesen Lauf sperren, damit ein paralleler Lauf sie nicht doppelt versendet.
    const claimUntil = new Date(now.getTime() + CLAIM_MINUTES * 60_000).toISOString();
    const { data: claimed } = await db
      .from("email_outbox")
      .update({ next_attempt_at: claimUntil })
      .eq("id", row.id)
      .eq("status", "pending")
      .lte("next_attempt_at", now.toISOString())
      .select("id");
    if (!claimed || claimed.length === 0) continue;

    let outcome: { ok: true } | { ok: false; error: string };
    try {
      outcome = await send({ to: row.to_email, subject: row.subject, html: row.html, replyTo: row.reply_to });
    } catch (e) {
      outcome = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    const attempts = row.attempts + 1;

    if (outcome.ok) {
      const { error: upErr } = await db
        .from("email_outbox")
        .update({ status: "sent", sent_at: now.toISOString(), attempts, last_error: null })
        .eq("id", row.id);
      if (upErr) console.error("[outbox] Versand ok, aber Status nicht gespeichert:", upErr.message);
      result.sent++;
    } else if (attempts >= MAX_ATTEMPTS) {
      await db.from("email_outbox").update({ status: "failed", attempts, last_error: outcome.error }).eq("id", row.id);
      if (row.inquiry_id) {
        await db.from("inquiry_events").insert({
          company_id: row.company_id,
          inquiry_id: row.inquiry_id,
          type: "email_failed",
          payload: { outbox_id: row.id, error: outcome.error },
        });
      }
      result.failed++;
    } else {
      await db
        .from("email_outbox")
        .update({ attempts, last_error: outcome.error, next_attempt_at: nextAttemptAt(attempts, now).toISOString() })
        .eq("id", row.id);
      result.retried++;
    }
  }
  return result;
}

const FLUSH_TIMEOUT_MS = 8000;

/**
 * Versucht, fällige E-Mails sofort zu senden (direkt nach dem Speichern einer Anfrage oder einer Antwort).
 * Wirft nie und wartet höchstens `timeoutMs`; was dann nicht gesendet ist, übernimmt der nächste Cron-Lauf.
 */
export async function flushOutboxSafely(
  db: DbClient,
  send: SendFn,
  now: Date = new Date(),
  timeoutMs: number = FLUSH_TIMEOUT_MS,
): Promise<void> {
  try {
    const result = await withTimeout(processOutbox(db, send, now), timeoutMs);
    if (result.timedOut) console.warn("[outbox] Sofortversand dauert zu lange, der Cron-Lauf übernimmt den Rest.");
  } catch (e) {
    console.error("[outbox] Sofortversand nicht möglich:", (e as Error).message);
  }
}

/** Zustand einer eingereihten Mail für die Anzeige: sent, failed oder queued (noch nicht gesendet). */
export async function deliveryStatus(
  db: DbClient,
  companyId: string,
  outboxId: string,
): Promise<"sent" | "failed" | "queued"> {
  const { data } = await db
    .from("email_outbox")
    .select("status")
    .eq("id", outboxId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (data?.status === "sent") return "sent";
  if (data?.status === "failed") return "failed";
  return "queued";
}
