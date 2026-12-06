import type { InquiryStatus } from "@/lib/inquiry-types";

export const STATUS_LABEL_DE: Record<InquiryStatus, string> = {
  new: "Neu",
  in_progress: "In Bearbeitung",
  offer_sent: "Angebot gesendet",
  appointment_set: "Termin vereinbart",
  done: "Erledigt",
  rejected: "Abgelehnt",
};

/** Was als Nächstes zu tun ist, je Status. */
export const NEXT_STEP_DE: Record<InquiryStatus, string> = {
  new: "Anfrage lesen und dem Kunden antworten.",
  in_progress: "Angebot erstellen oder einen Termin vereinbaren.",
  offer_sent: "Auf die Antwort des Kunden warten und einen Termin vereinbaren.",
  appointment_set: "Termin wahrnehmen und danach als erledigt markieren.",
  done: "Nichts mehr zu tun. Bei Bedarf archivieren.",
  rejected: "Nichts mehr zu tun. Bei Bedarf archivieren.",
};

/** Erlaubt alles außer demselben Status und dem Zurück auf „Neu“. */
export function canTransition(from: InquiryStatus, to: InquiryStatus): boolean {
  return from !== to && to !== "new";
}

export type StatusChangePlan = {
  patch: { status: InquiryStatus; first_response_at?: string };
  event: { type: "status_changed"; payload: { from: InquiryStatus; to: InquiryStatus } };
};

/**
 * Plant einen Statuswechsel: was in der Anfrage zu ändern ist und welches Ereignis in die Zeitleiste kommt.
 * Der erste Wechsel weg von „Neu“ setzt first_response_at, falls es noch leer ist.
 */
export function planStatusChange(
  current: { status: InquiryStatus; first_response_at: string | null },
  to: InquiryStatus,
  nowIso: string,
): StatusChangePlan {
  if (!canTransition(current.status, to)) {
    throw new Error(`Der Wechsel von „${STATUS_LABEL_DE[current.status]}“ zu „${STATUS_LABEL_DE[to]}“ ist nicht möglich.`);
  }
  const patch: StatusChangePlan["patch"] = { status: to };
  if (current.status === "new" && current.first_response_at === null) patch.first_response_at = nowIso;
  return { patch, event: { type: "status_changed", payload: { from: current.status, to } } };
}
