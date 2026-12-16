import { createServerFn } from "@tanstack/react-start";
import { requireCompanyPermission } from "@/lib/company-middleware";
import { validateNote, validateReply } from "@/lib/inquiry-detail";
import type { InquiryStatus } from "@/lib/inquiry-types";
import { isUuid } from "@/lib/validation";

export type InquiryDetail = {
  inquiry: {
    id: string;
    reference: string;
    status: InquiryStatus;
    source: "form" | "manual";
    review_state: "ok" | "needs_review";
    service_name: string | null;
    description: string;
    address_text: string | null;
    postal_code: string | null;
    preferred_period: string | null;
    duplicate_of: string | null;
    archived_at: string | null;
    deleted_at: string | null;
    first_response_at: string | null;
    estimated_hours: number | null;
    created_at: string;
    customer_id: string;
  };
  customer: { id: string; name: string; email: string; phone: string | null } | null;
  events: { id: string; type: string; payload: Record<string, unknown>; created_at: string }[];
  photos: { path: string; url: string }[];
  otherInquiries: { id: string; reference: string; status: InquiryStatus; created_at: string }[];
  duplicateOf: { id: string; reference: string } | null;
  appointments: { id: string; starts_at: string; ends_at: string; note: string | null }[];
};

const INQUIRY_COLUMNS =
  "id, reference, status, source, review_state, service_name, description, address_text, postal_code, preferred_period, duplicate_of, archived_at, deleted_at, first_response_at, estimated_hours, created_at, customer_id, customer:customers(id, name, email, phone)";

export const getInquiry = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("orders.read")])
  .validator((data: unknown) => {
    const id = (data as { id?: unknown } | null)?.id;
    if (!isUuid(id)) throw new Error("Ungültige Anfrage-ID");
    return { id };
  })
  .handler(async ({ data, context }): Promise<InquiryDetail> => {
    const { supabase, companyId } = context;
    const { data: row, error } = await supabase
      .from("inquiries")
      .select(INQUIRY_COLUMNS)
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (error || !row) throw new Error("Anfrage nicht gefunden");

    const { customer: rawCustomer, ...inquiry } = row as Record<string, unknown>;
    const customer = (Array.isArray(rawCustomer) ? rawCustomer[0] : rawCustomer) as InquiryDetail["customer"] | null;

    const [events, photoRows, others, dup, appts] = await Promise.all([
      supabase
        .from("inquiry_events")
        .select("id, type, payload, created_at")
        .eq("inquiry_id", data.id)
        .eq("company_id", companyId)
        .order("created_at", { ascending: true }),
      supabase.from("inquiry_photos").select("storage_path").eq("inquiry_id", data.id).eq("company_id", companyId),
      supabase
        .from("inquiries")
        .select("id, reference, status, created_at")
        .eq("company_id", companyId)
        .eq("customer_id", inquiry.customer_id as string)
        .neq("id", data.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(20),
      inquiry.duplicate_of
        ? supabase.from("inquiries").select("id, reference").eq("id", inquiry.duplicate_of as string).eq("company_id", companyId).maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from("appointments")
        .select("id, starts_at, ends_at, note")
        .eq("inquiry_id", data.id)
        .eq("company_id", companyId)
        .order("starts_at", { ascending: true }),
    ]);

    const { signedPhotoUrls } = await import("@/lib/server/photos.server");
    const photos = await signedPhotoUrls(
      supabase as never,
      (photoRows.data ?? []).map((p) => p.storage_path as string),
      companyId,
    );

    return {
      inquiry: inquiry as InquiryDetail["inquiry"],
      customer,
      events: (events.data ?? []) as InquiryDetail["events"],
      photos,
      otherInquiries: (others.data ?? []) as InquiryDetail["otherInquiries"],
      duplicateOf: (dup.data ?? null) as InquiryDetail["duplicateOf"],
      appointments: (appts.data ?? []) as InquiryDetail["appointments"],
    };
  });

export const addNote = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator((data: unknown) => {
    const r = validateNote(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId, userId } = context;
    const { data: owned } = await supabase
      .from("inquiries")
      .select("id")
      .eq("id", data.inquiryId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!owned) throw new Error("Anfrage nicht gefunden");
    const { error } = await supabase
      .from("inquiry_events")
      .insert({ company_id: companyId, inquiry_id: data.inquiryId, actor_id: userId, type: "note", payload: { text: data.text } });
    if (error) throw new Error("Die Notiz konnte nicht gespeichert werden");
    return { ok: true as const };
  });

/**
 * Antwort per E-Mail an den Kunden. Die Zugehörigkeit der Anfrage prüft getContact mit dem Nutzer-Client (Zugriffsregeln);
 * geschrieben wird mit der Service-Rolle, denn die E-Mail-Warteschlange dürfen Nutzer nicht beschreiben.
 * Danach wird sofort versucht zu senden. Rückgabe: sent, queued (Wiederholung folgt) oder failed.
 */
export const sendReply = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator((data: unknown) => {
    const r = validateReply(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }): Promise<{ ok: true; delivery: "sent" | "queued" | "failed" }> => {
    const { supabase, companyId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { handleReply } = await import("@/lib/server/reply.server");
    const { deliveryStatus, flushOutboxSafely } = await import("@/lib/server/outbox.server");
    const { sendEmail } = await import("@/lib/server/email.server");

    const { data: company, error } = await supabase
      .from("companies")
      .select("id, name, contact_email")
      .eq("id", companyId)
      .single();
    if (error || !company) throw new Error("Firma nicht gefunden");

    const { outboxId } = await handleReply(
      {
        db: supabaseAdmin as never,
        company: { id: company.id, name: company.name, contactEmail: company.contact_email },
        now: new Date(),
        getContact: async (inquiryId) => {
          const { data: row } = await supabase
            .from("inquiries")
            .select("first_response_at, customer:customers(email)")
            .eq("id", inquiryId)
            .eq("company_id", companyId)
            .maybeSingle();
          if (!row) return null;
          const c = Array.isArray(row.customer) ? row.customer[0] : row.customer;
          return c?.email ? { email: c.email as string, firstResponseAt: (row.first_response_at as string | null) ?? null } : null;
        },
      },
      data,
    );
    await flushOutboxSafely(supabaseAdmin as never, sendEmail);
    return { ok: true, delivery: await deliveryStatus(supabaseAdmin as never, companyId, outboxId) };
  });

/** Antwort des Kunden von Hand in den Verlauf eintragen (E-Mail-Antworten kommen bei der Firma an, nicht in der App). */
export const addCustomerReply = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator((data: unknown) => {
    const r = validateNote(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId, userId } = context;
    const { data: owned } = await supabase
      .from("inquiries")
      .select("id")
      .eq("id", data.inquiryId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!owned) throw new Error("Anfrage nicht gefunden");
    const { error } = await supabase.from("inquiry_events").insert({
      company_id: companyId,
      inquiry_id: data.inquiryId,
      actor_id: userId,
      type: "customer_reply",
      payload: { text: data.text },
    });
    if (error) throw new Error("Die Antwort konnte nicht gespeichert werden");
    return { ok: true as const };
  });

export const createManualInquiry = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => {
    const { handleManualInquiry } = await import("@/lib/server/manual.server");
    return handleManualInquiry(context.supabase as never, context.companyId, data);
  });
