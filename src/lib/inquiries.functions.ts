import { createServerFn } from "@tanstack/react-start";
import { requireCompanyPermission } from "@/lib/company-middleware";
import { inboxCounts, type InboxCounts } from "@/lib/inbox";
import { planStatusChange } from "@/lib/inquiry-status";
import {
  INBOX_BUCKETS,
  INQUIRY_STATUSES,
  type InboxBucket,
  type InquiryListItem,
  type InquiryStatus,
} from "@/lib/inquiry-types";
import { isUuid } from "@/lib/validation";

function parseId(data: unknown): { id: string } {
  const id = (data as { id?: unknown } | null)?.id;
  if (!isUuid(id)) throw new Error("Ungültige Anfrage-ID");
  return { id };
}

function parseBucket(data: unknown): { bucket: InboxBucket } {
  const bucket = (data as { bucket?: unknown } | null)?.bucket;
  if (!INBOX_BUCKETS.includes(bucket as InboxBucket)) throw new Error("Ungültiges Fach");
  return { bucket: bucket as InboxBucket };
}

const LIST_COLUMNS =
  "id, reference, description, status, review_state, duplicate_of, archived_at, deleted_at, created_at, first_response_at, service_name, customer:customers(name, email)";

/** Anfragen eines Fachs, neueste zuerst. Zusätzlich die eingestellte Überfälligkeits-Grenze der Firma. */
export const listInquiries = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("orders.read")])
  .validator(parseBucket)
  .handler(async ({ data, context }): Promise<{ items: InquiryListItem[]; overdueHours: number }> => {
    const { supabase, companyId } = context;
    let query = supabase.from("inquiries").select(LIST_COLUMNS).eq("company_id", companyId);
    if (data.bucket === "open") query = query.is("deleted_at", null).is("archived_at", null).eq("review_state", "ok");
    else if (data.bucket === "needs_review") query = query.is("deleted_at", null).is("archived_at", null).eq("review_state", "needs_review");
    else if (data.bucket === "archive") query = query.is("deleted_at", null).not("archived_at", "is", null);
    else query = query.not("deleted_at", "is", null);

    const [{ data: rows, error }, { data: company }] = await Promise.all([
      query.order("created_at", { ascending: false }).limit(500),
      supabase.from("companies").select("overdue_hours").eq("id", companyId).maybeSingle(),
    ]);
    if (error) throw new Error("Anfragen konnten nicht geladen werden");

    const items = (rows ?? []).map((r: Record<string, unknown>): InquiryListItem => {
      const c = Array.isArray(r.customer) ? r.customer[0] : r.customer;
      const { customer: _customer, ...rest } = r;
      return {
        ...(rest as Omit<InquiryListItem, "customer_name" | "customer_email">),
        customer_name: (c as { name?: string } | null)?.name ?? null,
        customer_email: (c as { email?: string } | null)?.email ?? null,
      };
    });
    return { items, overdueHours: (company?.overdue_hours as number | undefined) ?? 24 };
  });

/** Zähler für Navigation und Posteingang plus Anzahl fehlgeschlagener E-Mails. */
export const getInboxCounts = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("orders.read")])
  .handler(async ({ context }): Promise<InboxCounts & { failedEmails: number }> => {
    const { supabase, companyId } = context;
    const [{ data: rows, error }, { data: company }, failed] = await Promise.all([
      supabase
        .from("inquiries")
        .select("status, review_state, created_at, deleted_at, archived_at")
        .eq("company_id", companyId)
        .limit(10000),
      supabase.from("companies").select("overdue_hours").eq("id", companyId).maybeSingle(),
      supabase.from("email_outbox").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "failed"),
    ]);
    if (error) throw new Error("Zähler konnten nicht geladen werden");
    const counts = inboxCounts((rows ?? []) as never, new Date(), (company?.overdue_hours as number | undefined) ?? 24);
    return { ...counts, failedEmails: failed.count ?? 0 };
  });

export const setInquiryStatus = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator((data: unknown) => {
    const status = (data as { status?: unknown } | null)?.status;
    if (!INQUIRY_STATUSES.includes(status as InquiryStatus)) throw new Error("Ungültiger Status");
    return { ...parseId(data), status: status as InquiryStatus };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId, userId } = context;
    const { data: current, error } = await supabase
      .from("inquiries")
      .select("status, first_response_at")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (error || !current) throw new Error("Anfrage nicht gefunden");
    const plan = planStatusChange(current as never, data.status, new Date().toISOString());
    const { error: upErr } = await supabase.from("inquiries").update(plan.patch).eq("id", data.id).eq("company_id", companyId);
    if (upErr) throw new Error("Status konnte nicht gespeichert werden");
    await supabase
      .from("inquiry_events")
      .insert({ company_id: companyId, inquiry_id: data.id, actor_id: userId, type: plan.event.type, payload: plan.event.payload });
    return { ok: true as const };
  });

async function mark(
  context: { supabase: any; companyId: string; userId: string },
  id: string,
  patch: Record<string, string | null>,
  eventType: string,
  guard?: (q: any) => any,
): Promise<void> {
  const { supabase, companyId, userId } = context;
  let q = supabase.from("inquiries").update(patch).eq("id", id).eq("company_id", companyId);
  if (guard) q = guard(q);
  const { data, error } = await q.select("id");
  if (error || !data || data.length === 0) throw new Error("Die Anfrage konnte nicht geändert werden");
  await supabase.from("inquiry_events").insert({ company_id: companyId, inquiry_id: id, actor_id: userId, type: eventType, payload: {} });
}

export const archiveInquiry = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator(parseId)
  .handler(async ({ data, context }) => {
    await mark(context, data.id, { archived_at: new Date().toISOString() }, "archived", (q) => q.is("deleted_at", null));
    return { ok: true as const };
  });

export const trashInquiry = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator(parseId)
  .handler(async ({ data, context }) => {
    await mark(context, data.id, { deleted_at: new Date().toISOString() }, "trashed");
    return { ok: true as const };
  });

/** Holt eine Anfrage aus dem Papierkorb oder aus dem Archiv zurück. */
export const restoreInquiry = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator(parseId)
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: row } = await supabase
      .from("inquiries")
      .select("deleted_at, archived_at")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!row) throw new Error("Anfrage nicht gefunden");
    const patch = row.deleted_at ? { deleted_at: null } : { archived_at: null };
    await mark(context, data.id, patch, "restored");
    return { ok: true as const };
  });

/** Endgültig löschen: nur aus dem Papierkorb, nur durch den Admin, mit Eintrag im Protokoll. */
export const purgeInquiry = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator(parseId)
  .handler(async ({ data, context }) => {
    const { supabase, companyId, userId } = context;
    const { data: removed, error } = await supabase
      .from("inquiries")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId)
      .not("deleted_at", "is", null)
      .select("id, reference");
    if (error || !removed || removed.length === 0) {
      throw new Error("Nur Anfragen im Papierkorb können endgültig gelöscht werden.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin
      .from("audit_log")
      .insert({ company_id: companyId, actor_id: userId, action: "inquiry_purged", target: removed[0].reference as string });
    return { ok: true as const };
  });

/** Übernimmt eine zur Prüfung markierte Anfrage als echte Anfrage (sie wandert ins Fach „Offen“). */
export const acceptInquiry = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator(parseId)
  .handler(async ({ data, context }) => {
    await mark(context, data.id, { review_state: "ok" }, "review_accepted", (q) => q.eq("review_state", "needs_review"));
    return { ok: true as const };
  });
