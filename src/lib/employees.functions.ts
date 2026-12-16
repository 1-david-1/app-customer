import { createServerFn } from "@tanstack/react-start";
import { berlinDateKey } from "@/lib/berlin-time";
import { addDaysKey } from "@/lib/date-keys";
import { requireCompanyPermission } from "@/lib/company-middleware";
import {
  assignmentConflicts,
  validateAbsence,
  validateAssignment,
  validateEmployee,
  type Absence,
  type Assignment,
  type Employee,
} from "@/lib/employees";
import { isUuid } from "@/lib/validation";

export type EmployeesOverview = {
  /** Serverzeit (ISO), damit alle Anzeigen denselben Zeitpunkt benutzen. */
  now: string;
  employees: Employee[];
  assignments: Assignment[];
  absences: Absence[];
};

const WINDOW_BACK_DAYS = 1;
const WINDOW_FORWARD_DAYS = 60;

export const getEmployeesOverview = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("employees.read")])
  .handler(async ({ context }): Promise<EmployeesOverview> => {
    const { supabase, companyId } = context;
    const now = new Date();
    const today = berlinDateKey(now);
    const fromIso = new Date(now.getTime() - WINDOW_BACK_DAYS * 86_400_000).toISOString();
    const toIso = new Date(now.getTime() + WINDOW_FORWARD_DAYS * 86_400_000).toISOString();
    const [employees, assignments, absences] = await Promise.all([
      supabase
        .from("employees")
        .select("id, name, job_title, phone, weekly_hours, work_days, active")
        .eq("company_id", companyId)
        .order("active", { ascending: false })
        .order("name"),
      supabase
        .from("employee_assignments")
        .select("id, employee_id, inquiry_id, title, location, starts_at, ends_at, note")
        .eq("company_id", companyId)
        .gte("ends_at", fromIso)
        .lte("starts_at", toIso)
        .order("starts_at")
        .limit(3000),
      supabase
        .from("employee_absences")
        .select("id, employee_id, starts_on, ends_on, reason, note")
        .eq("company_id", companyId)
        .gte("ends_on", addDaysKey(today, -WINDOW_BACK_DAYS))
        .lte("starts_on", addDaysKey(today, WINDOW_FORWARD_DAYS))
        .order("starts_on")
        .limit(2000),
    ]);
    if (employees.error) throw new Error("Mitarbeiter konnten nicht geladen werden");
    return {
      now: now.toISOString(),
      employees: (employees.data ?? []).map((e) => ({ ...e, weekly_hours: Number(e.weekly_hours) })) as Employee[],
      assignments: (assignments.data ?? []) as Assignment[],
      absences: (absences.data ?? []) as Absence[],
    };
  });

export const saveEmployee = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("employees.write")])
  .validator((data: unknown) => {
    const r = validateEmployee(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const row = {
      name: data.name,
      job_title: data.jobTitle,
      phone: data.phone,
      weekly_hours: data.weeklyHours,
      work_days: data.workDays,
      active: data.active,
    };
    if (data.id) {
      const { data: updated, error } = await supabase.from("employees").update(row).eq("id", data.id).eq("company_id", companyId).select("id");
      if (error || !updated || updated.length === 0) throw new Error("Der Mitarbeiter konnte nicht gespeichert werden");
      return { id: data.id };
    }
    const { data: created, error } = await supabase.from("employees").insert({ company_id: companyId, ...row }).select("id").single();
    if (error || !created) throw new Error("Der Mitarbeiter konnte nicht angelegt werden");
    return { id: created.id as string };
  });

const idInput = (label: string) => (data: unknown) => {
  const id = (data as { id?: unknown } | null)?.id;
  if (!isUuid(id)) throw new Error(`Ungültige ${label}`);
  return { id };
};

export const deleteEmployee = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("employees.write")])
  .validator(idInput("Mitarbeiter-ID"))
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { error } = await supabase.from("employees").delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error("Der Mitarbeiter konnte nicht gelöscht werden");
    return { ok: true as const };
  });

/** Legt einen Einsatz an. Überschneidungen mit anderen Einsätzen oder Abwesenheiten sind eine Warnung, kein Verbot. */
export const createAssignment = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("employees.write")])
  .validator((data: unknown) => {
    const r = validateAssignment(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }): Promise<{ id: string; conflicts: number; absent: boolean }> => {
    const { supabase, companyId } = context;
    const { data: employee } = await supabase
      .from("employees")
      .select("id, active")
      .eq("id", data.employeeId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!employee) throw new Error("Mitarbeiter nicht gefunden");
    if (data.inquiryId) {
      const { data: inquiry } = await supabase.from("inquiries").select("id").eq("id", data.inquiryId).eq("company_id", companyId).maybeSingle();
      if (!inquiry) throw new Error("Auftrag nicht gefunden");
    }

    const [overlapping, absences] = await Promise.all([
      supabase
        .from("employee_assignments")
        .select("id, employee_id, starts_at, ends_at")
        .eq("company_id", companyId)
        .eq("employee_id", data.employeeId)
        .lt("starts_at", data.ends_at)
        .gt("ends_at", data.starts_at),
      supabase
        .from("employee_absences")
        .select("id")
        .eq("company_id", companyId)
        .eq("employee_id", data.employeeId)
        .lte("starts_on", berlinDateKey(new Date(data.ends_at)))
        .gte("ends_on", berlinDateKey(new Date(data.starts_at))),
    ]);
    const conflicts = assignmentConflicts((overlapping.data ?? []) as never, data).length;

    const { data: created, error } = await supabase
      .from("employee_assignments")
      .insert({
        company_id: companyId,
        employee_id: data.employeeId,
        inquiry_id: data.inquiryId,
        title: data.title,
        location: data.location,
        starts_at: data.starts_at,
        ends_at: data.ends_at,
        note: data.note,
      })
      .select("id")
      .single();
    if (error || !created) throw new Error("Der Einsatz konnte nicht gespeichert werden");
    return { id: created.id as string, conflicts, absent: (absences.data ?? []).length > 0 };
  });

/** Beendet einen laufenden Einsatz jetzt (der Mitarbeiter ist danach wieder frei). */
export const endAssignment = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("employees.write")])
  .validator(idInput("Einsatz-ID"))
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const now = new Date();
    const { data: row } = await supabase
      .from("employee_assignments")
      .select("starts_at, ends_at")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (!row) throw new Error("Einsatz nicht gefunden");
    if (new Date(row.starts_at as string) >= now || new Date(row.ends_at as string) <= now) {
      throw new Error("Nur ein laufender Einsatz kann jetzt beendet werden.");
    }
    const { error } = await supabase
      .from("employee_assignments")
      .update({ ends_at: now.toISOString() })
      .eq("id", data.id)
      .eq("company_id", companyId);
    if (error) throw new Error("Der Einsatz konnte nicht beendet werden");
    return { ok: true as const };
  });

export const deleteAssignment = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("employees.write")])
  .validator(idInput("Einsatz-ID"))
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { error } = await supabase.from("employee_assignments").delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error("Der Einsatz konnte nicht gelöscht werden");
    return { ok: true as const };
  });

export const createAbsence = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("employees.write")])
  .validator((data: unknown) => {
    const r = validateAbsence(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: employee } = await supabase.from("employees").select("id").eq("id", data.employeeId).eq("company_id", companyId).maybeSingle();
    if (!employee) throw new Error("Mitarbeiter nicht gefunden");
    const { error } = await supabase.from("employee_absences").insert({
      company_id: companyId,
      employee_id: data.employeeId,
      starts_on: data.starts_on,
      ends_on: data.ends_on,
      reason: data.reason,
      note: data.note,
    });
    if (error) throw new Error("Die Abwesenheit konnte nicht gespeichert werden");
    return { ok: true as const };
  });

export const deleteAbsence = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("employees.write")])
  .validator(idInput("Abwesenheits-ID"))
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { error } = await supabase.from("employee_absences").delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error("Die Abwesenheit konnte nicht gelöscht werden");
    return { ok: true as const };
  });

export type OrderOption = { id: string; reference: string; customerName: string };

/** Offene Aufträge zur Auswahl, wenn ein Einsatz zu einem Auftrag gehört. */
export const listOrderOptions = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("orders.read")])
  .handler(async ({ context }): Promise<OrderOption[]> => {
    const { supabase, companyId } = context;
    const { one } = await import("@/lib/workspace-data");
    const { data, error } = await supabase
      .from("inquiries")
      .select("id, reference, customer:customers(name)")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .is("archived_at", null)
      .in("status", ["new", "in_progress", "offer_sent", "appointment_set"])
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error("Aufträge konnten nicht geladen werden");
    return (data ?? []).map((r) => ({
      id: r.id as string,
      reference: r.reference as string,
      customerName: one(r.customer as unknown as { name: string } | null)?.name ?? "",
    }));
  });
