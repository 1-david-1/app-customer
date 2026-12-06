/** Reine Logik für Termine: Prüfung, Überschneidungen, Gruppierung nach Berliner Tag. */
import { berlinDateKey, berlinWallTimeToDate } from "@/lib/berlin-time";
import type { InquiryStatus } from "@/lib/inquiry-types";
import { cleanText, fail, isUuid, type Validation } from "@/lib/validation";

export interface TimeRange {
  starts_at: string;
  ends_at: string;
}

const NOTE_MAX = 500;

/** Meldung, wenn der Zeitraum nicht gültig ist, sonst null. */
export function validateRange(r: TimeRange): string | null {
  const start = new Date(r.starts_at).getTime();
  const end = new Date(r.ends_at).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return "Bitte gib gültige Zeiten an.";
  if (end <= start) return "Das Ende muss nach dem Start liegen.";
  return null;
}

/** IDs der Termine, die sich mit dem Kandidaten überschneiden. Aneinanderstoßen zählt nicht. */
export function findConflicts(existing: (TimeRange & { id: string })[], candidate: TimeRange): string[] {
  const cs = new Date(candidate.starts_at).getTime();
  const ce = new Date(candidate.ends_at).getTime();
  return existing
    .filter((e) => new Date(e.starts_at).getTime() < ce && cs < new Date(e.ends_at).getTime())
    .map((e) => e.id);
}

/** Gruppiert nach dem Berliner Tag des Starts, aufsteigend nach Startzeit. */
export function groupByBerlinDay<T extends TimeRange>(list: T[]): Map<string, T[]> {
  const sorted = [...list].sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
  const out = new Map<string, T[]>();
  for (const item of sorted) {
    const key = berlinDateKey(new Date(item.starts_at));
    const bucket = out.get(key);
    if (bucket) bucket.push(item);
    else out.set(key, [item]);
  }
  return out;
}

/** Ein Termin macht aus Neu, In Bearbeitung und Angebot gesendet den Status „Termin vereinbart“. */
export function statusAfterAppointment(status: InquiryStatus): InquiryStatus {
  return status === "new" || status === "in_progress" || status === "offer_sent" ? "appointment_set" : status;
}

/** Wert eines datetime-local-Feldes ("2026-12-01T10:00") als Berliner Wanduhrzeit → Zeitpunkt. */
export function parseBerlinLocal(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  return berlinWallTimeToDate(year, month, day, hour, minute);
}

export type AppointmentInput = { inquiryId: string; starts_at: string; ends_at: string; note?: string };

export function validateAppointment(raw: unknown): Validation<AppointmentInput> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isUuid(r.inquiryId)) return fail("Ungültige Anfrage.");
  const s = cleanText(r.starts_at);
  const e = cleanText(r.ends_at);
  if (!s || !e) return fail("Bitte gib Start und Ende an.");
  const range = { starts_at: s, ends_at: e };
  const problem = validateRange(range);
  if (problem) return fail(problem);
  const note = cleanText(r.note);
  if (note && note.length > NOTE_MAX) return fail(`Die Notiz ist zu lang (höchstens ${NOTE_MAX} Zeichen).`);
  return {
    ok: true,
    value: {
      inquiryId: r.inquiryId,
      starts_at: new Date(s).toISOString(),
      ends_at: new Date(e).toISOString(),
      ...(note ? { note } : {}),
    },
  };
}
