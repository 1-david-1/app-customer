import { createServerFn } from "@tanstack/react-start";
import { requireCompanyPermission } from "@/lib/company-middleware";
import { validateAppointment } from "@/lib/appointments";
import { isUuid } from "@/lib/validation";

export type AppointmentListItem = {
  id: string;
  inquiry_id: string;
  starts_at: string;
  ends_at: string;
  note: string | null;
  reference: string | null;
  customer_name: string | null;
};

function parseRange(data: unknown): { from: string; to: string } {
  const r = (data ?? {}) as { from?: unknown; to?: unknown };
  const from = typeof r.from === "string" ? new Date(r.from) : null;
  const to = typeof r.to === "string" ? new Date(r.to) : null;
  if (!from || !to || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
    throw new Error("Ungültiger Zeitraum");
  }
  return { from: from.toISOString(), to: to.toISOString() };
}

/** Termine, die im Zeitraum beginnen oder hineinreichen. */
export const listAppointments = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("orders.read")])
  .validator(parseRange)
  .handler(async ({ data, context }): Promise<AppointmentListItem[]> => {
    const { supabase, companyId } = context;
    const { data: rows, error } = await supabase
      .from("appointments")
      .select("id, inquiry_id, starts_at, ends_at, note, inquiry:inquiries(reference, customer:customers(name))")
      .eq("company_id", companyId)
      .lt("starts_at", data.to)
      .gt("ends_at", data.from)
      .order("starts_at", { ascending: true })
      .limit(1000);
    if (error) throw new Error("Termine konnten nicht geladen werden");
    return (rows ?? []).map((r: Record<string, any>) => {
      const inq = Array.isArray(r.inquiry) ? r.inquiry[0] : r.inquiry;
      const cust = Array.isArray(inq?.customer) ? inq.customer[0] : inq?.customer;
      return {
        id: r.id,
        inquiry_id: r.inquiry_id,
        starts_at: r.starts_at,
        ends_at: r.ends_at,
        note: r.note ?? null,
        reference: inq?.reference ?? null,
        customer_name: cust?.name ?? null,
      };
    });
  });

/** Legt einen Termin an. Überschneidungen kommen als Warnung (conflicts) zurück. */
export const createAppointment = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator((data: unknown) => {
    const r = validateAppointment(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    const { handleCreateAppointment } = await import("@/lib/server/appointments.server");
    return handleCreateAppointment(
      { db: context.supabase as never, companyId: context.companyId, actorId: context.userId, now: new Date() },
      data,
    );
  });

export const deleteAppointment = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("orders.write")])
  .validator((data: unknown) => {
    const id = (data as { id?: unknown } | null)?.id;
    if (!isUuid(id)) throw new Error("Ungültige Termin-ID");
    return { id };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId, userId } = context;
    const { data: removed, error } = await supabase
      .from("appointments")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId)
      .select("inquiry_id");
    if (error || !removed || removed.length === 0) throw new Error("Der Termin konnte nicht gelöscht werden");
    await supabase.from("inquiry_events").insert({
      company_id: companyId,
      inquiry_id: removed[0].inquiry_id as string,
      actor_id: userId,
      type: "appointment_deleted",
      payload: {},
    });
    return { ok: true as const };
  });
