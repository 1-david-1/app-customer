import { describe, expect, it } from "vitest";
import { averageResponseHours, berlinDayRange, berlinWeekRange, weeklyBuckets } from "@/lib/dashboard-data";

const now = new Date("2026-11-30T12:00:00Z");
const row = (created: string, first: string | null) => ({ created_at: created, first_response_at: first });

describe("weeklyBuckets", () => {
  it("liefert genau 8 Wochen, fehlende mit 0, älteste zuerst", () => {
    const b = weeklyBuckets([], now, 8);
    expect(b).toHaveLength(8);
    expect(b.every((w) => w.count === 0)).toBe(true);
    expect(b[7].weekStart).toBe("2026-11-30");
    expect(b[0].weekStart).toBe("2026-10-12");
  });
  it("Sonntag 23:30 Berliner Zeit gehört zur alten Woche, Montag 00:30 zur neuen", () => {
    // Review Focus 5
    const b = weeklyBuckets(["2026-11-29T22:30:00Z", "2026-11-29T23:30:00Z"], now, 2);
    expect(b.find((w) => w.weekStart === "2026-11-23")?.count).toBe(1);
    expect(b.find((w) => w.weekStart === "2026-11-30")?.count).toBe(1);
  });
  it("Wochen bleiben über die Zeitumstellung hinweg Montage im Abstand von 7 Tagen", () => {
    const b = weeklyBuckets([], new Date("2026-10-26T12:00:00Z"), 3);
    expect(b.map((w) => w.weekStart)).toEqual(["2026-10-12", "2026-10-19", "2026-10-26"]);
  });
  it("zählt Anfragen außerhalb des Zeitraums nicht", () => {
    const b = weeklyBuckets(["2026-01-05T10:00:00Z", "2026-11-30T09:00:00Z"], now, 2);
    expect(b.reduce((s, w) => s + w.count, 0)).toBe(1);
  });
});

describe("averageResponseHours", () => {
  it("ohne Antworten → null", () => {
    expect(averageResponseHours([])).toBeNull();
    expect(averageResponseHours([row("2026-11-03T08:00:00Z", null)])).toBeNull();
  });
  it("Mittelwert nur über Zeilen mit Antwort", () => {
    expect(
      averageResponseHours([
        row("2026-11-01T08:00:00Z", "2026-11-01T10:00:00Z"),
        row("2026-11-02T08:00:00Z", "2026-11-02T12:00:00Z"),
        row("2026-11-03T08:00:00Z", null),
      ]),
    ).toBe(3);
  });
  it("eine Nachkommastelle", () => {
    expect(averageResponseHours([row("2026-11-01T08:00:00Z", "2026-11-01T08:20:00Z")])).toBe(0.3);
  });
  it("Antworten vor dem Eingang (Uhrenfehler) werden ignoriert", () => {
    expect(averageResponseHours([row("2026-11-01T10:00:00Z", "2026-11-01T09:00:00Z")])).toBeNull();
  });
});

describe("Berliner Tages- und Wochengrenzen", () => {
  it("Tag im Winter", () => {
    const r = berlinDayRange(new Date("2026-12-02T12:00:00Z"));
    expect(r.from.toISOString()).toBe("2026-12-01T23:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-02T23:00:00.000Z");
  });
  it("Tag im Sommer", () => {
    const r = berlinDayRange(new Date("2026-07-01T10:00:00Z"));
    expect(r.from.toISOString()).toBe("2026-06-30T22:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-07-01T22:00:00.000Z");
  });
  it("kurz nach Mitternacht Berliner Zeit zählt zum neuen Tag", () => {
    // Review Focus 5
    const r = berlinDayRange(new Date("2026-11-30T23:30:00Z"));
    expect(r.from.toISOString()).toBe("2026-11-30T23:00:00.000Z");
  });
  it("Woche Montag bis Montag", () => {
    const r = berlinWeekRange(new Date("2026-12-02T12:00:00Z"));
    expect(r.from.toISOString()).toBe("2026-11-29T23:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-06T23:00:00.000Z");
  });
  it("Woche mit Zeitumstellung (25.10.2026)", () => {
    const r = berlinWeekRange(new Date("2026-10-22T10:00:00Z"));
    expect(r.from.toISOString()).toBe("2026-10-18T22:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-10-25T23:00:00.000Z");
  });
});
