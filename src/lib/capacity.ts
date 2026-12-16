/**
 * Kapazitätsplanung: Wie viel Arbeit kann die Firma noch annehmen?
 *
 *  Kapazität  = Wochenstunden der aktiven Mitarbeiter an ihren Arbeitstagen, ohne Abwesenheit
 *  Gebucht    = der größere Wert aus (geplante Einsätze) und (geschätzter Aufwand laufender Aufträge).
 *               Beides beschreibt dieselbe Arbeit aus zwei Sichten; der größere Wert vermeidet Doppelzählung.
 *  Frei       = Kapazität abzüglich Puffer abzüglich Gebucht
 *  Aufträge   = Frei geteilt durch den Standardaufwand eines Auftrags (abgerundet)
 */
import { berlinDateKey, berlinWallTimeToDate } from "@/lib/berlin-time";
import { addDaysKey, isoWeekdayOfKey, mondayOfKey } from "@/lib/date-keys";
import { busyHoursInWindow, type Absence, type Assignment, type Employee } from "@/lib/employees";

export type CapacitySettings = { avgOrderHours: number; bufferPct: number };

export type CapacityInput = {
  employees: Employee[];
  assignments: Assignment[];
  absences: Absence[];
  /** Geschätzter Aufwand je laufendem Auftrag (null = nicht geschätzt, dann gilt der Standardaufwand). */
  orderHours: (number | null)[];
  settings: CapacitySettings;
  now: Date;
  weeks: number;
};

export type WeekCapacity = { weekStart: string; capacityHours: number; scheduledHours: number; utilizationPct: number };
export type EmployeeCapacity = { employeeId: string; name: string; capacityHours: number; scheduledHours: number; utilizationPct: number };

export type CapacityResult = {
  fromKey: string;
  toKey: string;
  weeks: number;
  capacityHours: number;
  bufferHours: number;
  scheduledHours: number;
  backlogHours: number;
  bookedHours: number;
  freeHours: number;
  utilizationPct: number;
  overbooked: boolean;
  ordersPossible: number;
  avgOrderHours: number;
  activeEmployees: number;
  openOrders: number;
  perWeek: WeekCapacity[];
  perEmployee: EmployeeCapacity[];
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

function dayStartOf(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return berlinWallTimeToDate(y, m, d, 0, 0).getTime();
}

export function computeCapacity(input: CapacityInput): CapacityResult {
  const { settings, now } = input;
  const fromKey = berlinDateKey(now);
  const toKey = addDaysKey(fromKey, input.weeks * 7); // ausschließlich
  const active = input.employees.filter((e) => e.active);

  const weekMap = new Map<string, { capacity: number; scheduled: number }>();
  const perEmployee: EmployeeCapacity[] = [];

  for (const e of active) {
    const own = input.assignments.filter((a) => a.employee_id === e.id);
    const ownAbsences = input.absences.filter((a) => a.employee_id === e.id);
    const perDay = e.weekly_hours / e.work_days.length;
    let capacity = 0;
    let scheduled = 0;
    for (let i = 0; i < input.weeks * 7; i++) {
      const key = addDaysKey(fromKey, i);
      if (!e.work_days.includes(isoWeekdayOfKey(key))) continue;
      if (ownAbsences.some((a) => a.starts_on <= key && key <= a.ends_on)) continue;
      const busy = Math.min(perDay, busyHoursInWindow(own, dayStartOf(key), dayStartOf(addDaysKey(key, 1))));
      capacity += perDay;
      scheduled += busy;
      const week = mondayOfKey(key);
      const slot = weekMap.get(week) ?? { capacity: 0, scheduled: 0 };
      slot.capacity += perDay;
      slot.scheduled += busy;
      weekMap.set(week, slot);
    }
    perEmployee.push({
      employeeId: e.id,
      name: e.name,
      capacityHours: round1(capacity),
      scheduledHours: round1(scheduled),
      utilizationPct: pct(scheduled, capacity),
    });
  }

  const capacityHours = perEmployee.reduce((s, e) => s + e.capacityHours, 0);
  const scheduledHours = perEmployee.reduce((s, e) => s + e.scheduledHours, 0);
  const backlogHours = input.orderHours.reduce<number>((s, h) => s + (h ?? settings.avgOrderHours), 0);
  const bookedHours = Math.max(scheduledHours, backlogHours);
  const bufferHours = (capacityHours * settings.bufferPct) / 100;
  const usable = capacityHours - bufferHours;
  const freeHours = Math.max(0, usable - bookedHours);

  const weeklyKeys: string[] = [];
  for (let i = 0; i < input.weeks * 7; i++) {
    const w = mondayOfKey(addDaysKey(fromKey, i));
    if (weeklyKeys[weeklyKeys.length - 1] !== w) weeklyKeys.push(w);
  }

  return {
    fromKey,
    toKey,
    weeks: input.weeks,
    capacityHours: round1(capacityHours),
    bufferHours: round1(bufferHours),
    scheduledHours: round1(scheduledHours),
    backlogHours: round1(backlogHours),
    bookedHours: round1(bookedHours),
    freeHours: round1(freeHours),
    utilizationPct: pct(bookedHours, capacityHours),
    overbooked: capacityHours > 0 ? bookedHours > usable : backlogHours > 0,
    ordersPossible: settings.avgOrderHours > 0 ? Math.floor(freeHours / settings.avgOrderHours) : 0,
    avgOrderHours: settings.avgOrderHours,
    activeEmployees: active.length,
    openOrders: input.orderHours.length,
    perWeek: weeklyKeys.map((weekStart) => {
      const s = weekMap.get(weekStart) ?? { capacity: 0, scheduled: 0 };
      return { weekStart, capacityHours: round1(s.capacity), scheduledHours: round1(s.scheduled), utilizationPct: pct(s.scheduled, s.capacity) };
    }),
    perEmployee,
  };
}

/** Status, die als laufender Auftrag zählen: angenommen, aber noch nicht erledigt. „Neu“ ist erst eine Anfrage. */
export const COMMITTED_STATUSES = ["in_progress", "offer_sent", "appointment_set"] as const;
