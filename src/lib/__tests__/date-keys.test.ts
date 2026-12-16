import { describe, expect, it } from "vitest";
import { addDaysKey, addMonths, diffDays, isDateKey, isoWeekdayOfKey, mondayOfKey, monthOfKey } from "../date-keys";

describe("date-keys", () => {
  it("erkennt echte Kalenderdaten", () => {
    expect(isDateKey("2026-12-12")).toBe(true);
    expect(isDateKey("2026-02-29")).toBe(false);
    expect(isDateKey("2028-02-29")).toBe(true);
    expect(isDateKey("2026-13-01")).toBe(false);
    expect(isDateKey("12.12.2026")).toBe(false);
    expect(isDateKey(null)).toBe(false);
  });
  it("rechnet Tage über Monats- und Jahresgrenzen", () => {
    expect(addDaysKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysKey("2026-03-01", -1)).toBe("2026-02-28");
    expect(diffDays("2026-12-01", "2026-12-12")).toBe(11);
    expect(diffDays("2026-12-12", "2026-12-01")).toBe(-11);
  });
  it("Wochentag und Montag (12.12.2026 ist ein Samstag)", () => {
    expect(isoWeekdayOfKey("2026-12-12")).toBe(6);
    expect(isoWeekdayOfKey("2026-12-13")).toBe(7);
    expect(mondayOfKey("2026-12-12")).toBe("2026-12-07");
    expect(mondayOfKey("2026-12-07")).toBe("2026-12-07");
  });
  it("Monate", () => {
    expect(monthOfKey("2026-12-12")).toBe("2026-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-06", -5)).toBe("2026-01");
  });
});
