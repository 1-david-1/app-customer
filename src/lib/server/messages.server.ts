// Server-only: Nachricht an einen Kunden aus der App (über die E-Mail-Warteschlange), mit Verlauf am Kunden.
import type { CustomerMessageInput } from "@/lib/customers";
import { replyToHtml } from "@/lib/inquiry-detail";
import type { DbClient } from "@/lib/server/db";
import { emailTemplate } from "@/lib/server/email.server";
import type { CompanyInfo } from "@/lib/server/intake.server";
import { enqueueEmail } from "@/lib/server/outbox.server";

export type MessageDeps = {
  /** Service-Rolle: die Warteschlange darf nur damit beschrieben werden. */
  db: DbClient;
  company: CompanyInfo;
  now: Date;
  actorId: string | null;
  /** Hat die Firma „Kunden aus der App anschreiben“ eingeschaltet? */
  isMessagingEnabled(): Promise<boolean>;
  /** E-Mail des Kunden; null, wenn es den Kunden in dieser Firma nicht gibt (Prüfung mit den Zugriffsregeln des Nutzers). */
  getCustomer(customerId: string): Promise<{ email: string } | null>;
};

/**
 * Reiht die Nachricht ein und legt den Verlaufseintrag an. Wirft, wenn die Funktion ausgeschaltet ist,
 * der Kunde nicht gefunden wird oder das Einreihen scheitert, damit nie der Eindruck entsteht, eine Mail sei unterwegs.
 */
export async function handleCustomerMessage(deps: MessageDeps, input: CustomerMessageInput): Promise<{ outboxId: string }> {
  if (!(await deps.isMessagingEnabled())) {
    throw new Error("Die Kommunikation mit Kunden ist ausgeschaltet. Du kannst sie in den Einstellungen einschalten.");
  }
  const customer = await deps.getCustomer(input.customerId);
  if (!customer) throw new Error("Kunde nicht gefunden");

  const outboxId = await enqueueEmail(
    deps.db,
    {
      companyId: deps.company.id,
      to: customer.email,
      subject: input.subject,
      html: emailTemplate({ heading: deps.company.name, bodyHtml: replyToHtml(input.body) }),
      replyTo: deps.company.contactEmail,
    },
    deps.now,
  );

  const { error } = await deps.db.from("customer_messages").insert({
    company_id: deps.company.id,
    customer_id: input.customerId,
    subject: input.subject,
    body: input.body,
    outbox_id: outboxId,
    sent_by: deps.actorId,
  });
  if (error) console.error("[messages] Verlaufseintrag nicht gespeichert:", error.message);
  return { outboxId };
}
