import { describe, expect, it } from "vitest";
import { computeCapacity } from "../capacity";
import type { Absence, Assignment, Employee } from "../employees";

// Montag 7.12.2026, 08:00 Uhr Berlin = 07:00 UTC
const NOW = new Date("2026-12-07T07:00:00Z");
const E = (id: string, hours = 40, days = [1, 2, 3, 4, 5], active = true): Employee => ({
  id,
  name: `MA ${id}`,
  job_title: null,
  phone: null,
  weekly_hours: hours,
  work_days: days,
  active,
});
const settings = { avgOrderHours: 8, bufferPct: 0 };
const base = { assignments: [] as Assignment[], absences: [] as Absence[], orderHours: [] as (number | null)[], settings, now: NOW, weeks: 1 };

describe("computeCapacity", () => {
  it("2 Mitarbeiter à 40 Std., 1 Woche, nichts gebucht: 80 Std. frei, 10 Aufträge möglich", () => {
    const r = computeCapacity({ ...base, employees: [E("a"), E("b")] });
    expect(r).toMatchObject({ capacityHours: 80, bookedHours: 0, freeHours: 80, ordersPossible: 10, utilizationPct: 0, overbooked: false });
  });

  it("laufende Aufträge mit geschätztem Aufwand und Standardaufwand verbrauchen Kapazität", () => {
    const r = computeCapacity({ ...base, employees: [E("a"), E("b")], orderHours: [16, null, 4] }); // 16 + 8 + 4 = 28
    expect(r.backlogHours).toBe(28);
    expect(r.freeHours).toBe(52);
    expect(r.ordersPossible).toBe(6);
    expect(r.openOrders).toBe(3);
  });

  it("Puffer bleibt frei", () => {
    const r = computeCapacity({ ...base, employees: [E("a"), E("b")], settings: { avgOrderHours: 8, bufferPct: 25 } });
    expect(r.bufferHours).toBe(20);
    expect(r.freeHours).toBe(60);
    expect(r.ordersPossible).toBe(7);
  });

  it("gebucht ist der größere Wert aus geplanten Einsätzen und Auftragsaufwand (keine Doppelzählung)", () => {
    const a: Assignment = {
      id: "x",
      employee_id: "a",
      inquiry_id: null,
      title: "Hecke",
      location: null,
      starts_at: "2026-12-07T07:00:00Z",
      ends_at: "2026-12-07T15:00:00Z", // 8 Std.
      note: null,
    };
    const r = computeCapacity({ ...base, employees: [E("a")], assignments: [a], orderHours: [4] });
    expect(r.scheduledHours).toBe(8);
    expect(r.backlogHours).toBe(4);
    expect(r.bookedHours).toBe(8);
    const r2 = computeCapacity({ ...base, employees: [E("a")], assignments: [a], orderHours: [20] });
    expect(r2.bookedHours).toBe(20);
  });

  it("Abwesenheit und Nicht-Arbeitstage senken die Kapazität; inaktive Mitarbeiter zählen nicht", () => {
    const absence: Absence = { id: "u", employee_id: "a", starts_on: "2026-12-08", ends_on: "2026-12-09", reason: "vacation", note: null };
    const r = computeCapacity({
      ...base,
      employees: [E("a"), E("b", 40, [1, 2, 3, 4, 5], false), E("c", 20, [6, 7])],
      absences: [absence],
    });
    // a: 3 von 5 Tagen = 24 Std.; b inaktiv; c: Sa/So = 20 Std. (Montag ist heute, Sa und So liegen in den 7 Tagen)
    expect(r.capacityHours).toBe(44);
    expect(r.activeEmployees).toBe(2);
  });

  it("Einsätze an freien Tagen oder in der Abwesenheit zählen nicht als gebucht; Tagesgrenze = Tagesstunden", () => {
    const long: Assignment = {
      id: "l",
      employee_id: "a",
      inquiry_id: null,
      title: "Baustelle",
      location: null,
      starts_at: "2026-12-07T05:00:00Z",
      ends_at: "2026-12-07T21:00:00Z", // 16 Std. an einem 8-Std.-Tag
      note: null,
    };
    const r = computeCapacity({ ...base, employees: [E("a")], assignments: [long] });
    expect(r.scheduledHours).toBe(8);
  });

  it("ohne Mitarbeiter: keine Kapazität, 0 Aufträge, bei Aufträgen überbucht", () => {
    expect(computeCapacity({ ...base, employees: [] })).toMatchObject({ capacityHours: 0, ordersPossible: 0, utilizationPct: 0, overbooked: false });
    expect(computeCapacity({ ...base, employees: [], orderHours: [5] }).overbooked).toBe(true);
  });

  it("überbucht: freie Stunden nie negativ, Auslastung über 100 Prozent", () => {
    const r = computeCapacity({ ...base, employees: [E("a")], orderHours: [60] });
    expect(r.freeHours).toBe(0);
    expect(r.ordersPossible).toBe(0);
    expect(r.utilizationPct).toBe(150);
    expect(r.overbooked).toBe(true);
  });

  it("Wochenwerte: erste Woche teilweise, wenn heute nicht Montag ist", () => {
    const wed = new Date("2026-12-09T08:00:00Z"); // Mittwoch
    const r = computeCapacity({ ...base, now: wed, weeks: 2, employees: [E("a")] });
    expect(r.perWeek.map((w) => w.weekStart)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]);
    expect(r.perWeek.map((w) => w.capacityHours)).toEqual([24, 40, 16]); // Mi–Fr, volle Woche, Mo–Di
    expect(r.capacityHours).toBe(80);
  });

  it("je Mitarbeiter: Auslastung", () => {
    const a: Assignment = {
      id: "x",
      employee_id: "a",
      inquiry_id: null,
      title: "Hecke",
      location: null,
      starts_at: "2026-12-07T07:00:00Z",
      ends_at: "2026-12-07T11:00:00Z",
      note: null,
    };
    const r = computeCapacity({ ...base, employees: [E("a"), E("b")], assignments: [a] });
    expect(r.perEmployee.find((e) => e.employeeId === "a")).toMatchObject({ capacityHours: 40, scheduledHours: 4, utilizationPct: 10 });
    expect(r.perEmployee.find((e) => e.employeeId === "b")).toMatchObject({ scheduledHours: 0, utilizationPct: 0 });
  });
});
