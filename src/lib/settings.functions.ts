import { createServerFn } from "@tanstack/react-start";
import { requireCompanyPermission } from "@/lib/company-middleware";
import { averageResponseHours, berlinDayRange, berlinWeekRange, weeklyBuckets } from "@/lib/dashboard-data";
import { inboxCounts, type InboxCounts } from "@/lib/inbox";
import { validateCompanySettings, validateService } from "@/lib/settings";
import { isUuid } from "@/lib/validation";

export type DashboardStats = {
  counts: InboxCounts & { failedEmails: number };
  appointmentsToday: number;
  appointmentsWeek: number;
  perWeek: { weekStart: string; count: number }[];
  avgResponseHours: number | null;
};

const NINETY_DAYS_MS = 90 * 86_400_000;

export const getDashboardStats = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("orders.read")])
  .handler(async ({ context }): Promise<DashboardStats> => {
    const { supabase, companyId } = context;
    const now = new Date();
    const week = berlinWeekRange(now);
    const day = berlinDayRange(now);

    const [inq, company, appts, failed] = await Promise.all([
      supabase
        .from("inquiries")
        .select("status, review_state, created_at, deleted_at, archived_at, first_response_at")
        .eq("company_id", companyId)
        .limit(10000),
      supabase.from("companies").select("overdue_hours").eq("id", companyId).maybeSingle(),
      supabase
        .from("appointments")
        .select("starts_at")
        .eq("company_id", companyId)
        .gte("starts_at", week.from.toISOString())
        .lt("starts_at", week.to.toISOString()),
      supabase.from("email_outbox").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "failed"),
    ]);
    if (inq.error) throw new Error("Die Übersicht konnte nicht geladen werden");

    const rows = (inq.data ?? []) as {
      status: never;
      review_state: never;
      created_at: string;
      deleted_at: string | null;
      archived_at: string | null;
      first_response_at: string | null;
    }[];
    const overdueHours = (company.data?.overdue_hours as number | undefined) ?? 24;
    const visible = rows.filter((r) => !r.deleted_at);
    const since = new Date(now.getTime() - NINETY_DAYS_MS).toISOString();
    const apptTimes = (appts.data ?? []).map((a) => new Date(a.starts_at as string).getTime());

    return {
      counts: { ...inboxCounts(rows, now, overdueHours), failedEmails: failed.count ?? 0 },
      appointmentsToday: apptTimes.filter((t) => t >= day.from.getTime() && t < day.to.getTime()).length,
      appointmentsWeek: apptTimes.length,
      perWeek: weeklyBuckets(visible.map((r) => r.created_at), now, 8),
      avgResponseHours: averageResponseHours(visible.filter((r) => r.created_at >= since)),
    };
  });

export const updateCompanySettings = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("settings.manage")])
  .validator((data: unknown) => {
    const r = validateCompanySettings(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: updated, error } = await supabase
      .from("companies")
      .update({
        name: data.name,
        contact_email: data.contactEmail,
        privacy_url: data.privacyUrl,
        imprint_url: data.imprintUrl,
        overdue_hours: data.overdueHours,
      })
      .eq("id", companyId)
      .select("id");
    if (error || !updated || updated.length === 0) throw new Error("Die Einstellungen konnten nicht gespeichert werden");
    return { ok: true as const };
  });

export type ServiceItem = { id: string; name: string; active: boolean };

export const listServices = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("settings.manage")])
  .handler(async ({ context }): Promise<ServiceItem[]> => {
    const { supabase, companyId } = context;
    const { data, error } = await supabase
      .from("services")
      .select("id, name, active")
      .eq("company_id", companyId)
      .order("sort", { ascending: true })
      .order("name", { ascending: true });
    if (error) throw new Error("Leistungen konnten nicht geladen werden");
    return (data ?? []) as ServiceItem[];
  });

export const saveService = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("settings.manage")])
  .validator((data: unknown) => {
    const r = validateService(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    if (data.id) {
      const { data: updated, error } = await supabase
        .from("services")
        .update({ name: data.name, active: data.active })
        .eq("id", data.id)
        .eq("company_id", companyId)
        .select("id");
      if (error || !updated || updated.length === 0) throw new Error("Die Leistung konnte nicht gespeichert werden");
      return { ok: true as const };
    }
    const { data: last } = await supabase
      .from("services")
      .select("sort")
      .eq("company_id", companyId)
      .order("sort", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { error } = await supabase
      .from("services")
      .insert({ company_id: companyId, name: data.name, active: data.active, sort: ((last?.sort as number | undefined) ?? 0) + 1 });
    if (error) throw new Error("Die Leistung konnte nicht gespeichert werden");
    return { ok: true as const };
  });

export const deleteService = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("settings.manage")])
  .validator((data: unknown) => {
    const id = (data as { id?: unknown } | null)?.id;
    if (!isUuid(id)) throw new Error("Ungültige Leistung");
    return { id };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { error } = await supabase.from("services").delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error("Die Leistung konnte nicht gelöscht werden");
    return { ok: true as const };
  });
