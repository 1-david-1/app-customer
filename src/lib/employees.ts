/**
 * Reine Logik für Mitarbeiter: Prüfung der Eingaben, Verfügbarkeit („wer ist wann frei, wo eingesetzt, bis wann“)
 * und die Tagesleiste. Tage zählen in deutscher Ortszeit (siehe berlin-time.ts).
 */
import { findConflicts } from "@/lib/appointments";
import { berlinDateKey, berlinWallTimeToDate } from "@/lib/berlin-time";
import { addDaysKey, isDateKey, isoWeekdayOfKey } from "@/lib/date-keys";
import { cleanText, fail, isUuid, type Validation } from "@/lib/validation";

export type Employee = {
  id: string;
  name: string;
  job_title: string | null;
  phone: string | null;
  weekly_hours: number;
  work_days: number[];
  active: boolean;
};

export type Assignment = {
  id: string;
  employee_id: string;
  inquiry_id: string | null;
  title: string;
  location: string | null;
  starts_at: string;
  ends_at: string;
  note: string | null;
};

export const ABSENCE_REASONS = ["vacation", "training", "unavailable", "other"] as const;
export type AbsenceReason = (typeof ABSENCE_REASONS)[number];
export const ABSENCE_LABEL_DE: Record<AbsenceReason, string> = {
  vacation: "Urlaub",
  training: "Fortbildung",
  unavailable: "Nicht verfügbar",
  other: "Sonstiges",
};

export type Absence = {
  id: string;
  employee_id: string;
  starts_on: string;
  ends_on: string;
  reason: AbsenceReason;
  note: string | null;
};

export const WEEKDAY_SHORT_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;

// ---------------------------------------------------------------------------
// Prüfung
// ---------------------------------------------------------------------------

function optional(v: unknown, max: number, label: string): Validation<string | null> {
  const t = cleanText(v);
  if (t === null || t === "") return { ok: true, value: null };
  if (t.length > max) return fail(`${label} ist zu lang (höchstens ${max} Zeichen).`);
  return { ok: true, value: t };
}

export type EmployeeInput = {
  id?: string;
  name: string;
  jobTitle: string | null;
  phone: string | null;
  weeklyHours: number;
  workDays: number[];
  active: boolean;
};

export function validateEmployee(raw: unknown): Validation<EmployeeInput> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (r.id !== undefined && r.id !== null && !isUuid(r.id)) return fail("Ungültiger Mitarbeiter.");
  const name = cleanText(r.name);
  if (!name) return fail("Bitte gib einen Namen an.");
  if (name.length > 120) return fail("Der Name ist zu lang (höchstens 120 Zeichen).");
  const jobTitle = optional(r.jobTitle, 120, "Die Funktion");
  if (!jobTitle.ok) return jobTitle;
  const phone = optional(r.phone, 40, "Die Telefonnummer");
  if (!phone.ok) return phone;
  const hours = typeof r.weeklyHours === "string" && r.weeklyHours.trim() !== "" ? Number(r.weeklyHours.replace(",", ".")) : r.weeklyHours;
  if (typeof hours !== "number" || !Number.isFinite(hours) || hours <= 0 || hours > 80) {
    return fail("Die Wochenstunden müssen zwischen 0,5 und 80 liegen.");
  }
  const days = Array.isArray(r.workDays) ? r.workDays : [1, 2, 3, 4, 5];
  const workDays = [...new Set(days.map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort();
  if (workDays.length === 0 || workDays.length !== new Set(days.map(Number)).size) return fail("Bitte wähle mindestens einen Arbeitstag.");
  return {
    ok: true,
    value: {
      ...(isUuid(r.id) ? { id: r.id } : {}),
      name,
      jobTitle: jobTitle.value,
      phone: phone.value,
      weeklyHours: Math.round(hours * 10) / 10,
      workDays,
      active: r.active !== false,
    },
  };
}

export type AssignmentInput = {
  employeeId: string;
  inquiryId: string | null;
  title: string;
  location: string | null;
  starts_at: string;
  ends_at: string;
  note: string | null;
};

export function validateAssignment(raw: unknown): Validation<AssignmentInput> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isUuid(r.employeeId)) return fail("Ungültiger Mitarbeiter.");
  if (r.inquiryId !== undefined && r.inquiryId !== null && r.inquiryId !== "" && !isUuid(r.inquiryId)) return fail("Ungültiger Auftrag.");
  const title = cleanText(r.title);
  if (!title) return fail("Bitte beschreibe kurz den Einsatz (z. B. Hecke schneiden).");
  if (title.length > 160) return fail("Die Beschreibung ist zu lang (höchstens 160 Zeichen).");
  const location = optional(r.location, 200, "Der Einsatzort");
  if (!location.ok) return location;
  const note = optional(r.note, 500, "Die Notiz");
  if (!note.ok) return note;
  const s = cleanText(r.starts_at);
  const e = cleanText(r.ends_at);
  if (!s || !e) return fail("Bitte gib Start und Ende an.");
  const start = new Date(s).getTime();
  const end = new Date(e).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return fail("Bitte gib gültige Zeiten an.");
  if (end <= start) return fail("Das Ende muss nach dem Start liegen.");
  return {
    ok: true,
    value: {
      employeeId: r.employeeId,
      inquiryId: isUuid(r.inquiryId) ? r.inquiryId : null,
      title,
      location: location.value,
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(end).toISOString(),
      note: note.value,
    },
  };
}

export type AbsenceInput = { employeeId: string; starts_on: string; ends_on: string; reason: AbsenceReason; note: string | null };

export function validateAbsence(raw: unknown): Validation<AbsenceInput> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isUuid(r.employeeId)) return fail("Ungültiger Mitarbeiter.");
  if (!isDateKey(r.starts_on) || !isDateKey(r.ends_on)) return fail("Bitte gib Beginn und Ende als Datum an.");
  if (r.ends_on < r.starts_on) return fail("Das Ende darf nicht vor dem Beginn liegen.");
  const reason = (ABSENCE_REASONS as readonly unknown[]).includes(r.reason) ? (r.reason as AbsenceReason) : "unavailable";
  const note = optional(r.note, 300, "Die Notiz");
  if (!note.ok) return note;
  return { ok: true, value: { employeeId: r.employeeId, starts_on: r.starts_on, ends_on: r.ends_on, reason, note: note.value } };
}

/** IDs der Einsätze desselben Mitarbeiters, die sich mit dem Kandidaten überschneiden. */
export function assignmentConflicts(existing: Assignment[], candidate: { employeeId: string; starts_at: string; ends_at: string }, ignoreId?: string): string[] {
  return findConflicts(
    existing.filter((a) => a.employee_id === candidate.employeeId && a.id !== ignoreId),
    candidate,
  );
}

// ---------------------------------------------------------------------------
// Verfügbarkeit
// ---------------------------------------------------------------------------

type Interval = { start: number; end: number; kind: "assignment" | "absence"; assignment?: Assignment; absence?: Absence };

function dayStart(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return berlinWallTimeToDate(y, m, d, 0, 0);
}

/** Beginn des ersten Berliner Tages nach der Abwesenheit. */
function absenceInterval(a: Absence): Interval {
  return { start: dayStart(a.starts_on).getTime(), end: dayStart(addDaysKey(a.ends_on, 1)).getTime(), kind: "absence", absence: a };
}

function intervalsOf(assignments: Assignment[], absences: Absence[]): Interval[] {
  const list: Interval[] = [];
  for (const a of assignments) {
    const start = new Date(a.starts_at).getTime();
    const end = new Date(a.ends_at).getTime();
    if (!Number.isNaN(start) && !Number.isNaN(end) && end > start) list.push({ start, end, kind: "assignment", assignment: a });
  }
  for (const a of absences) list.push(absenceInterval(a));
  return list.sort((x, y) => x.start - y.start);
}

export type EmployeeState = "available" | "assigned" | "absent";

export type EmployeeStatus = {
  state: EmployeeState;
  /** Laufender Einsatz (auch bei Abwesenheit, falls beides gilt). */
  current: Assignment | null;
  absence: Absence | null;
  /** Nächster Einsatz, der noch nicht begonnen hat. */
  next: Assignment | null;
  /** Bis wann belegt: Ende der zusammenhängenden Kette aus Einsätzen und Abwesenheiten. null = jetzt frei. */
  busyUntil: Date | null;
  /** Ist der Mitarbeiter jetzt frei: bis wann (Beginn des nächsten Einsatzes oder der nächsten Abwesenheit). null = nichts geplant. */
  freeUntil: Date | null;
};

/**
 * Status eines Mitarbeiters zum Zeitpunkt `now`. `assignments` und `absences` gehören zu diesem Mitarbeiter.
 * Aneinanderstoßende oder überlappende Einsätze zählen als eine Kette: „belegt bis“ ist das Ende der Kette.
 */
export function employeeStatus(assignments: Assignment[], absences: Absence[], now: Date): EmployeeStatus {
  const t = now.getTime();
  const list = intervalsOf(assignments, absences);
  const active = list.filter((i) => i.start <= t && t < i.end);
  const absentNow = active.find((i) => i.kind === "absence");
  const current = active.find((i) => i.kind === "assignment");

  const upcoming = list.filter((i) => i.start > t);
  const nextAssignment = upcoming.find((i) => i.kind === "assignment")?.assignment ?? null;

  if (active.length === 0) {
    return {
      state: "available",
      current: null,
      absence: null,
      next: nextAssignment,
      busyUntil: null,
      freeUntil: upcoming.length > 0 ? new Date(upcoming[0].start) : null,
    };
  }

  let end = Math.max(...active.map((i) => i.end));
  for (let grown = true; grown; ) {
    grown = false;
    for (const i of list) {
      if (i.start <= end && i.end > end) {
        end = i.end;
        grown = true;
      }
    }
  }
  return {
    state: absentNow ? "absent" : "assigned",
    current: current?.assignment ?? null,
    absence: absentNow?.absence ?? null,
    next: nextAssignment,
    busyUntil: new Date(end),
    freeUntil: null,
  };
}

export type DayCell = {
  key: string;
  state: "free" | "assigned" | "absent" | "off";
  /** Geplante Stunden an diesem Tag (Einsätze, ohne Doppelzählung). */
  hours: number;
  titles: string[];
};

const HOUR_MS = 3_600_000;

/** Stunden, die die Einsätze im Zeitfenster [from, to) belegen (überlappende Einsätze zählen einmal). */
export function busyHoursInWindow(assignments: Assignment[], from: number, to: number): number {
  const clipped = assignments
    .map((a) => [Math.max(new Date(a.starts_at).getTime(), from), Math.min(new Date(a.ends_at).getTime(), to)] as const)
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const [s, e] of clipped) {
    if (s > curEnd) {
      if (curEnd > curStart) total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    } else if (e > curEnd) curEnd = e;
  }
  if (curEnd > curStart) total += curEnd - curStart;
  return total / HOUR_MS;
}

/** Tagesleiste ab `startKey` für `days` Tage. Abwesenheit geht vor Einsatz, Nicht-Arbeitstage zeigen „off“. */
export function dayStrip(employee: Employee, assignments: Assignment[], absences: Absence[], startKey: string, days: number): DayCell[] {
  const cells: DayCell[] = [];
  for (let i = 0; i < days; i++) {
    const key = addDaysKey(startKey, i);
    const from = dayStart(key).getTime();
    const to = dayStart(addDaysKey(key, 1)).getTime();
    const absent = absences.some((a) => a.starts_on <= key && key <= a.ends_on);
    const inDay = assignments.filter((a) => new Date(a.starts_at).getTime() < to && new Date(a.ends_at).getTime() > from);
    const hours = busyHoursInWindow(inDay, from, to);
    const workDay = employee.work_days.includes(isoWeekdayOfKey(key));
    const state: DayCell["state"] = absent ? "absent" : inDay.length > 0 ? "assigned" : workDay ? "free" : "off";
    cells.push({ key, state, hours: Math.round(hours * 10) / 10, titles: inDay.map((a) => a.title) });
  }
  return cells;
}

/** Berliner Tag des Zeitpunkts als Schlüssel (für Vergleiche mit Abwesenheiten). */
export function todayKeyOf(now: Date): string {
  return berlinDateKey(now);
}
