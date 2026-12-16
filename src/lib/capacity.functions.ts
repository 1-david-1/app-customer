import { createServerFn } from "@tanstack/react-start";
import { berlinDateKey, berlinWallTimeToDate } from "@/lib/berlin-time";
import { COMMITTED_STATUSES, computeCapacity, type CapacityResult } from "@/lib/capacity";
import { addDaysKey, mondayOfKey } from "@/lib/date-keys";
import { requireCompanyPermission } from "@/lib/company-middleware";
import type { Absence, Assignment, Employee } from "@/lib/employees";
import type { InquiryStatus } from "@/lib/inquiry-types";
import { validateEstimatedHours } from "@/lib/settings";
import { isUuid } from "@/lib/validation";
import { loadWorkspaceSettings, one } from "@/lib/workspace-data";

export type CapacityOverview = {
  result: CapacityResult;
  settings: { avgOrderHours: number; capacityBufferPct: number };
  /** Neue Anfragen, die noch nicht angenommen sind (zählen nicht zur Auslastung). */
  newRequests: number;
};

function dayStart(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return berlinWallTimeToDate(y, m, d, 0, 0);
}

export const getCapacity = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("capacity.read")])
  .validator((data: unknown) => {
    const w = Number((data as { weeks?: unknown } | null)?.weeks ?? 4);
    return { weeks: [2, 4, 8, 12].includes(w) ? w : 4 };
  })
  .handler(async ({ data, context }): Promise<CapacityOverview> => {
    const { supabase, companyId } = context;
    const now = new Date();
    const fromKey = berlinDateKey(now);
    const toKey = addDaysKey(fromKey, data.weeks * 7);

    const [settings, employees, assignments, absences, orders, requests] = await Promise.all([
      loadWorkspaceSettings(supabase as never, companyId),
      supabase.from("employees").select("id, name, job_title, phone, weekly_hours, work_days, active").eq("company_id", companyId).eq("active", true),
      supabase
        .from("employee_assignments")
        .select("id, employee_id, inquiry_id, title, location, starts_at, ends_at, note")
        .eq("company_id", companyId)
        .lt("starts_at", dayStart(toKey).toISOString())
        .gt("ends_at", dayStart(fromKey).toISOString())
        .limit(5000),
      supabase
        .from("employee_absences")
        .select("id, employee_id, starts_on, ends_on, reason, note")
        .eq("company_id", companyId)
        .lt("starts_on", toKey)
        .gte("ends_on", fromKey)
        .limit(3000),
      supabase
        .from("inquiries")
        .select("estimated_hours")
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .in("status", [...COMMITTED_STATUSES])
        .limit(5000),
      supabase
        .from("inquiries")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .eq("status", "new"),
    ]);
    if (employees.error || assignments.error || absences.error || orders.error) throw new Error("Die Kapazität konnte nicht berechnet werden");

    const result = computeCapacity({
      employees: (employees.data ?? []).map((e) => ({ ...e, weekly_hours: Number(e.weekly_hours) })) as Employee[],
      assignments: (assignments.data ?? []) as Assignment[],
      absences: (absences.data ?? []) as Absence[],
      orderHours: (orders.data ?? []).map((o) => (o.estimated_hours === null ? null : Number(o.estimated_hours))),
      settings: { avgOrderHours: settings.avgOrderHours, bufferPct: settings.capacityBufferPct },
      now,
      weeks: data.weeks,
    });
    return {
      result,
      settings: { avgOrderHours: settings.avgOrderHours, capacityBufferPct: settings.capacityBufferPct },
      newRequests: requests.count ?? 0,
    };
  });

export type CommittedOrder = {
  id: string;
  reference: string;
  status: InquiryStatus;
  customerName: string;
  estimatedHours: number | null;
};

/** Laufende Aufträge, deren Aufwand in die Kapazität eingeht. Hier lässt sich der Aufwand schätzen. */
export const listCommittedOrders = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("orders.read")])
  .handler(async ({ context }): Promise<CommittedOrder[]> => {
    const { supabase, companyId } = context;
    const { data, error } = await supabase
      .from("inquiries")
      .select("id, reference, status, estimated_hours, customer:customers(name)")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .is("archived_at", null)
      .in("status", [...COMMITTED_STATUSES])
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error("Aufträge konnten nicht geladen werden");
    return (data ?? []).map((r) => ({
      id: r.id as string,
      reference: r.reference as string,
      status: r.status as InquiryStatus,
      customerName: one(r.customer as unknown as { name: string } | null)?.name ?? "",
      estimatedHours: r.estimated_hours === null ? null : Number(r.estimated_hours),
    }));
  });

export const setEstimatedHours = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator((data: unknown) => {
    const r = (data ?? {}) as { inquiryId?: unknown; hours?: unknown };
    if (!isUuid(r.inquiryId)) throw new Error("Ungültige Anfrage");
    const hours = validateEstimatedHours(r.hours);
    if (!hours.ok) throw new Error(hours.message);
    return { inquiryId: r.inquiryId, hours: hours.value };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: updated, error } = await supabase
      .from("inquiries")
      .update({ estimated_hours: data.hours })
      .eq("id", data.inquiryId)
      .eq("company_id", companyId)
      .select("id");
    if (error || !updated || updated.length === 0) throw new Error("Der Aufwand konnte nicht gespeichert werden");
    return { ok: true as const };
  });

export type OrderFlowWeek = { weekStart: string; created: number; done: number };

/** Anfragen pro Woche: neu eingegangen und erledigt (letzte 8 Wochen). Grundlage für die Nutzungsgrafik. */
export const getOrderFlow = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("orders.read")])
  .handler(async ({ context }): Promise<OrderFlowWeek[]> => {
    const { supabase, companyId } = context;
    const WEEKS = 8;
    const thisMonday = mondayOfKey(berlinDateKey(new Date()));
    const firstMonday = addDaysKey(thisMonday, -(WEEKS - 1) * 7);
    const since = dayStart(firstMonday).toISOString();
    const [created, done] = await Promise.all([
      supabase.from("inquiries").select("created_at").eq("company_id", companyId).gte("created_at", since).limit(10000),
      supabase
        .from("inquiry_events")
        .select("created_at")
        .eq("company_id", companyId)
        .eq("type", "status_changed")
        .contains("payload", { to: "done" })
        .gte("created_at", since)
        .limit(10000),
    ]);
    const weeks = new Map<string, OrderFlowWeek>();
    for (let i = 0; i < WEEKS; i++) {
      const weekStart = addDaysKey(firstMonday, i * 7);
      weeks.set(weekStart, { weekStart, created: 0, done: 0 });
    }
    for (const r of created.data ?? []) {
      const w = weeks.get(mondayOfKey(berlinDateKey(new Date(r.created_at as string))));
      if (w) w.created++;
    }
    for (const r of done.data ?? []) {
      const w = weeks.get(mondayOfKey(berlinDateKey(new Date(r.created_at as string))));
      if (w) w.done++;
    }
    return [...weeks.values()];
  });
