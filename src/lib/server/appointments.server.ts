// Server-only: Termin anlegen. Konflikte sind eine Warnung, kein Verbot.
import { findConflicts, statusAfterAppointment, validateAppointment, type AppointmentInput } from "@/lib/appointments";
import { planStatusChange } from "@/lib/inquiry-status";
import type { InquiryStatus } from "@/lib/inquiry-types";
import type { DbClient } from "@/lib/server/db";

export type AppointmentDeps = { db: DbClient; companyId: string; actorId: string | null; now: Date };

/** Legt den Termin an, setzt bei Bedarf den Status auf „Termin vereinbart“ und schreibt die Ereignisse. */
export async function handleCreateAppointment(
  deps: AppointmentDeps,
  input: AppointmentInput,
): Promise<{ id: string; conflicts: string[] }> {
  const { db, companyId, actorId, now } = deps;
  const checked = validateAppointment(input);
  if (!checked.ok) throw new Error(checked.message);
  const appt = checked.value;

  const { data: inquiry } = await db
    .from("inquiries")
    .select("status, first_response_at")
    .eq("id", appt.inquiryId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (!inquiry) throw new Error("Anfrage nicht gefunden");

  const { data: overlapping } = await db
    .from("appointments")
    .select("id, starts_at, ends_at")
    .eq("company_id", companyId)
    .lt("starts_at", appt.ends_at)
    .gt("ends_at", appt.starts_at);
  const conflicts = findConflicts((overlapping ?? []) as never, appt);

  const { data: created, error } = await db
    .from("appointments")
    .insert({
      company_id: companyId,
      inquiry_id: appt.inquiryId,
      starts_at: appt.starts_at,
      ends_at: appt.ends_at,
      note: appt.note ?? null,
    })
    .select("id")
    .single();
  if (error || !created) throw new Error("Der Termin konnte nicht gespeichert werden.");

  const log = async (type: string, payload: Record<string, unknown>) => {
    const { error: evError } = await db
      .from("inquiry_events")
      .insert({ company_id: companyId, inquiry_id: appt.inquiryId, actor_id: actorId, type, payload });
    if (evError) console.error(`[appointments] Ereignis '${type}' nicht gespeichert:`, evError.message);
  };

  const current = inquiry as { status: InquiryStatus; first_response_at: string | null };
  const next = statusAfterAppointment(current.status);
  if (next !== current.status) {
    const plan = planStatusChange(current, next, now.toISOString());
    const { error: upError } = await db
      .from("inquiries")
      .update(plan.patch)
      .eq("id", appt.inquiryId)
      .eq("company_id", companyId);
    if (upError) console.error("[appointments] Status nicht gesetzt:", upError.message);
    else await log(plan.event.type, plan.event.payload);
  }
  await log("appointment_created", { starts_at: appt.starts_at, ends_at: appt.ends_at });

  return { id: created.id as string, conflicts };
}
