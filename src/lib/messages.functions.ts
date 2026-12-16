import { createServerFn } from "@tanstack/react-start";
import { requireCompanyPermission } from "@/lib/company-middleware";
import { validateCustomerMessage } from "@/lib/customers";

/**
 * Nachricht an einen Kunden. Nur wenn die Firma die Funktion in den Einstellungen eingeschaltet hat.
 * Rückgabe: sent, queued (Wiederholung folgt) oder failed.
 */
export const sendCustomerMessage = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("messages.send")])
  .validator((data: unknown) => {
    const r = validateCustomerMessage(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }): Promise<{ ok: true; delivery: "sent" | "queued" | "failed" }> => {
    const { supabase, companyId, userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { handleCustomerMessage } = await import("@/lib/server/messages.server");
    const { deliveryStatus, flushOutboxSafely } = await import("@/lib/server/outbox.server");
    const { sendEmail } = await import("@/lib/server/email.server");
    const { checkRateLimit } = await import("@/lib/server/rate-limit.server");
    const { loadWorkspaceSettings } = await import("@/lib/workspace-data");

    // Schutz vor Missbrauch (z. B. gekaperter Zugang): je Firma höchstens 40 Nachrichten pro Stunde.
    if (!(await checkRateLimit({ action: "customer-message", key: companyId, max: 40, windowSeconds: 3600 }))) {
      throw new Error("Es wurden sehr viele Nachrichten gesendet. Bitte versuche es später noch einmal.");
    }

    const { data: company, error } = await supabase.from("companies").select("id, name, contact_email").eq("id", companyId).single();
    if (error || !company) throw new Error("Firma nicht gefunden");

    const { outboxId } = await handleCustomerMessage(
      {
        db: supabaseAdmin as never,
        company: { id: company.id, name: company.name, contactEmail: company.contact_email },
        now: new Date(),
        actorId: userId,
        isMessagingEnabled: async () => (await loadWorkspaceSettings(supabase as never, companyId)).messagingEnabled,
        getCustomer: async (customerId) => {
          const { data: row } = await supabase
            .from("customers")
            .select("email")
            .eq("id", customerId)
            .eq("company_id", companyId)
            .maybeSingle();
          return row?.email ? { email: row.email as string } : null;
        },
      },
      data,
    );
    await flushOutboxSafely(supabaseAdmin as never, sendEmail);
    return { ok: true, delivery: await deliveryStatus(supabaseAdmin as never, companyId, outboxId) };
  });
