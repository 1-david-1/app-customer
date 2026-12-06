// Server-only: Antwort an den Kunden aus der App senden (über die E-Mail-Warteschlange).
import { replyToHtml, type ReplyInput } from "@/lib/inquiry-detail";
import type { DbClient } from "@/lib/server/db";
import { emailTemplate } from "@/lib/server/email.server";
import type { CompanyInfo } from "@/lib/server/intake.server";
import { enqueueEmail } from "@/lib/server/outbox.server";

export type ReplyDeps = {
  /** Service-Rolle: die Warteschlange darf nur damit beschrieben werden. Die Zugehörigkeit prüft getContact. */
  db: DbClient;
  company: CompanyInfo;
  now: Date;
  /** E-Mail des Kunden dieser Anfrage; null, wenn es die Anfrage in dieser Firma nicht gibt. */
  getContact(inquiryId: string): Promise<{ email: string; firstResponseAt: string | null } | null>;
};

/**
 * Reiht die Antwort ein. Wirft, wenn die Anfrage nicht gefunden wird oder das Einreihen scheitert:
 * Der Admin soll nie glauben, eine Mail sei unterwegs, wenn sie es nicht ist.
 */
export async function handleReply(deps: ReplyDeps, input: ReplyInput): Promise<{ outboxId: string }> {
  const contact = await deps.getContact(input.inquiryId);
  if (!contact) throw new Error("Anfrage nicht gefunden");

  const outboxId = await enqueueEmail(deps.db, {
    companyId: deps.company.id,
    inquiryId: input.inquiryId,
    to: contact.email,
    subject: input.subject,
    html: emailTemplate({ heading: deps.company.name, bodyHtml: replyToHtml(input.body) }),
    replyTo: deps.company.contactEmail,
  }, deps.now);

  const { error: eventError } = await deps.db.from("inquiry_events").insert({
    company_id: deps.company.id,
    inquiry_id: input.inquiryId,
    type: "email_sent",
    payload: { subject: input.subject, outbox_id: outboxId },
  });
  if (eventError) console.error("[reply] Ereignis 'email_sent' nicht gespeichert:", eventError.message);

  if (contact.firstResponseAt === null) {
    const { error } = await deps.db
      .from("inquiries")
      .update({ first_response_at: deps.now.toISOString() })
      .eq("id", input.inquiryId)
      .eq("company_id", deps.company.id);
    if (error) console.error("[reply] first_response_at nicht gesetzt:", error.message);
  }
  return { outboxId };
}
