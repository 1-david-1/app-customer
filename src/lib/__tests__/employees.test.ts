import { describe, expect, it } from "vitest";
import {
  assignmentConflicts,
  busyHoursInWindow,
  dayStrip,
  employeeStatus,
  validateAbsence,
  validateAssignment,
  validateEmployee,
  type Absence,
  type Assignment,
  type Employee,
} from "../employees";

const ID1 = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";

const emp: Employee = { id: ID1, name: "Jonas", job_title: null, phone: null, weekly_hours: 40, work_days: [1, 2, 3, 4, 5], active: true };
let n = 0;
const asg = (startsAt: string, endsAt: string, over: Partial<Assignment> = {}): Assignment => ({
  id: `a${++n}`,
  employee_id: ID1,
  inquiry_id: null,
  title: "Hecke schneiden",
  location: "Musterstr. 1",
  starts_at: startsAt,
  ends_at: endsAt,
  note: null,
  ...over,
});
const abs = (from: string, to: string): Absence => ({ id: `b${++n}`, employee_id: ID1, starts_on: from, ends_on: to, reason: "vacation", note: null });

// 12.12.2026 ist Samstag; 10:00 Uhr Berliner Zeit (Winter, UTC+1) = 09:00 UTC
const NOW = new Date("2026-12-11T09:00:00Z"); // Freitag 10:00 Uhr Berlin

describe("employeeStatus", () => {
  it("ohne Einsätze: verfügbar, nichts geplant", () => {
    const s = employeeStatus([], [], NOW);
    expect(s).toMatchObject({ state: "available", current: null, next: null, busyUntil: null, freeUntil: null });
  });

  it("laufender Einsatz: im Einsatz bis zum Ende", () => {
    const a = asg("2026-12-11T07:00:00Z", "2026-12-11T13:00:00Z");
    const s = employeeStatus([a], [], NOW);
    expect(s.state).toBe("assigned");
    expect(s.current?.id).toBe(a.id);
    expect(s.busyUntil?.toISOString()).toBe("2026-12-11T13:00:00.000Z");
  });

  it("aneinanderstoßende Einsätze sind eine Kette; belegt bis zum Ende der Kette", () => {
    const a = asg("2026-12-11T07:00:00Z", "2026-12-11T11:00:00Z");
    const b = asg("2026-12-11T11:00:00Z", "2026-12-11T15:00:00Z");
    const c = asg("2026-12-11T14:00:00Z", "2026-12-11T16:30:00Z"); // überlappt b
    const later = asg("2026-12-12T07:00:00Z", "2026-12-12T09:00:00Z"); // Lücke bis morgen
    const s = employeeStatus([later, c, b, a], [], NOW);
    expect(s.busyUntil?.toISOString()).toBe("2026-12-11T16:30:00.000Z");
    // „next“ ist der nächste noch nicht begonnene Einsatz (hier das Glied b der Kette), nicht der nach der Kette
    expect(s.next?.id).toBe(b.id);
  });

  it("verfügbar, aber nächster Einsatz steht an: frei bis dahin", () => {
    const next = asg("2026-12-11T12:00:00Z", "2026-12-11T14:00:00Z");
    const s = employeeStatus([next], [], NOW);
    expect(s.state).toBe("available");
    expect(s.freeUntil?.toISOString()).toBe("2026-12-11T12:00:00.000Z");
    expect(s.next?.id).toBe(next.id);
  });

  it("vergangene Einsätze zählen nicht", () => {
    const s = employeeStatus([asg("2026-12-10T07:00:00Z", "2026-12-10T15:00:00Z")], [], NOW);
    expect(s.state).toBe("available");
    expect(s.next).toBeNull();
  });

  it("Abwesenheit geht vor Einsatz; belegt bis zum Morgen nach dem letzten Abwesenheitstag (Berliner Mitternacht)", () => {
    const a = asg("2026-12-11T07:00:00Z", "2026-12-11T13:00:00Z");
    const s = employeeStatus([a], [abs("2026-12-11", "2026-12-14")], NOW);
    expect(s.state).toBe("absent");
    expect(s.absence?.ends_on).toBe("2026-12-14");
    expect(s.current?.id).toBe(a.id);
    expect(s.busyUntil?.toISOString()).toBe("2026-12-14T23:00:00.000Z"); // 15.12. 00:00 Uhr Berlin
  });

  it("Einsatz, der in eine Abwesenheit hineinläuft, verlängert die Belegung", () => {
    const a = asg("2026-12-11T07:00:00Z", "2026-12-12T23:00:00Z"); // bis Sa 24:00 Berlin = So 00:00 → stößt an Urlaub ab So
    const s = employeeStatus([a], [abs("2026-12-13", "2026-12-14")], NOW);
    expect(s.state).toBe("assigned");
    expect(s.busyUntil?.toISOString()).toBe("2026-12-14T23:00:00.000Z");
  });

  it("Sommerzeit: Berliner Mitternacht liegt bei UTC+2", () => {
    const summer = new Date("2026-07-10T09:00:00Z");
    const s = employeeStatus([], [abs("2026-07-10", "2026-07-10")], summer);
    expect(s.busyUntil?.toISOString()).toBe("2026-07-10T22:00:00.000Z");
  });

  it("ignoriert kaputte Einsätze (Ende vor Start)", () => {
    const s = employeeStatus([asg("2026-12-11T13:00:00Z", "2026-12-11T07:00:00Z")], [], NOW);
    expect(s.state).toBe("available");
  });
});

describe("busyHoursInWindow", () => {
  it("überlappende Einsätze zählen nur einmal", () => {
    const list = [asg("2026-12-11T07:00:00Z", "2026-12-11T11:00:00Z"), asg("2026-12-11T09:00:00Z", "2026-12-11T12:00:00Z")];
    expect(busyHoursInWindow(list, Date.parse("2026-12-11T00:00:00Z"), Date.parse("2026-12-12T00:00:00Z"))).toBe(5);
  });
  it("schneidet am Fenster ab", () => {
    const list = [asg("2026-12-10T22:00:00Z", "2026-12-11T02:00:00Z")];
    expect(busyHoursInWindow(list, Date.parse("2026-12-11T00:00:00Z"), Date.parse("2026-12-12T00:00:00Z"))).toBe(2);
  });
});

describe("dayStrip", () => {
  it("zeigt frei, Einsatz, Abwesenheit und Nicht-Arbeitstage", () => {
    const list = [asg("2026-12-07T07:00:00Z", "2026-12-07T15:00:00Z")];
    const cells = dayStrip(emp, list, [abs("2026-12-09", "2026-12-09")], "2026-12-07", 7);
    expect(cells.map((c) => c.state)).toEqual(["assigned", "free", "absent", "free", "free", "off", "off"]);
    expect(cells[0].hours).toBe(8);
    expect(cells[0].titles).toEqual(["Hecke schneiden"]);
  });
});

describe("assignmentConflicts", () => {
  it("findet nur Überschneidungen desselben Mitarbeiters", () => {
    const mine = asg("2026-12-11T07:00:00Z", "2026-12-11T10:00:00Z");
    const other = asg("2026-12-11T07:00:00Z", "2026-12-11T10:00:00Z", { employee_id: ID2 });
    const cand = { employeeId: ID1, starts_at: "2026-12-11T09:00:00Z", ends_at: "2026-12-11T12:00:00Z" };
    expect(assignmentConflicts([mine, other], cand)).toEqual([mine.id]);
    expect(assignmentConflicts([mine], { ...cand, starts_at: "2026-12-11T10:00:00Z" })).toEqual([]); // stößt nur an
    expect(assignmentConflicts([mine], cand, mine.id)).toEqual([]);
  });
});

describe("Prüfung", () => {
  it("validateEmployee", () => {
    expect(validateEmployee({ name: "Eva", weeklyHours: "32,5", workDays: [1, 2, 3, 4] })).toMatchObject({
      ok: true,
      value: { name: "Eva", weeklyHours: 32.5, workDays: [1, 2, 3, 4], active: true },
    });
    expect(validateEmployee({ name: " ", weeklyHours: 40 })).toMatchObject({ ok: false });
    expect(validateEmployee({ name: "A", weeklyHours: 0 })).toMatchObject({ ok: false });
    expect(validateEmployee({ name: "A", weeklyHours: 81 })).toMatchObject({ ok: false });
    expect(validateEmployee({ name: "A", weeklyHours: 40, workDays: [] })).toMatchObject({ ok: false });
    expect(validateEmployee({ name: "A", weeklyHours: 40, workDays: [0, 9] })).toMatchObject({ ok: false });
    expect(validateEmployee({ name: "A", weeklyHours: 40, workDays: [3, 1, 3] })).toMatchObject({ ok: true, value: { workDays: [1, 3] } });
  });

  it("validateAssignment", () => {
    const ok = validateAssignment({ employeeId: ID1, title: "Rasen", starts_at: "2026-12-11T07:00:00Z", ends_at: "2026-12-11T09:00:00Z" });
    expect(ok).toMatchObject({ ok: true, value: { inquiryId: null, location: null } });
    expect(validateAssignment({ employeeId: ID1, title: "", starts_at: "2026-12-11T07:00:00Z", ends_at: "2026-12-11T09:00:00Z" })).toMatchObject({ ok: false });
    expect(validateAssignment({ employeeId: ID1, title: "x", starts_at: "2026-12-11T09:00:00Z", ends_at: "2026-12-11T07:00:00Z" })).toMatchObject({
      ok: false,
      message: expect.stringContaining("Ende"),
    });
    expect(validateAssignment({ employeeId: "x", title: "x", starts_at: "a", ends_at: "b" })).toMatchObject({ ok: false });
  });

  it("validateAbsence", () => {
    expect(validateAbsence({ employeeId: ID1, starts_on: "2026-12-14", ends_on: "2026-12-18", reason: "vacation" })).toMatchObject({ ok: true });
    expect(validateAbsence({ employeeId: ID1, starts_on: "2026-12-18", ends_on: "2026-12-14" })).toMatchObject({ ok: false });
    expect(validateAbsence({ employeeId: ID1, starts_on: "2026-02-30", ends_on: "2026-03-01" })).toMatchObject({ ok: false });
    // unbekannte Gründe (auch „krank“) werden nicht gespeichert, sondern zu „nicht verfügbar“
    expect(validateAbsence({ employeeId: ID1, starts_on: "2026-12-14", ends_on: "2026-12-14", reason: "sick" })).toMatchObject({
      ok: true,
      value: { reason: "unavailable" },
    });
  });
});
