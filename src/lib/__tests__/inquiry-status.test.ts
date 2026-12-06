import { describe, expect, it } from "vitest";
import { INQUIRY_STATUSES } from "@/lib/inquiry-types";
import {
  NEXT_STEP_DE,
  STATUS_LABEL_DE,
  canTransition,
  planStatusChange,
} from "@/lib/inquiry-status";

describe("Status", () => {
  it("sechs Status in fester Reihenfolge", () => {
    expect([...INQUIRY_STATUSES]).toEqual(["new", "in_progress", "offer_sent", "appointment_set", "done", "rejected"]);
  });
  it("deutsche Bezeichnungen", () => {
    expect(STATUS_LABEL_DE).toEqual({
      new: "Neu",
      in_progress: "In Bearbeitung",
      offer_sent: "Angebot gesendet",
      appointment_set: "Termin vereinbart",
      done: "Erledigt",
      rejected: "Abgelehnt",
    });
  });
  it("zu jedem Status gibt es einen Hinweis, was als Nächstes zu tun ist", () => {
    for (const s of INQUIRY_STATUSES) expect(NEXT_STEP_DE[s].length).toBeGreaterThan(5);
  });
  it("canTransition", () => {
    expect(canTransition("new", "new")).toBe(false);
    expect(canTransition("new", "in_progress")).toBe(true);
    expect(canTransition("done", "in_progress")).toBe(true);
    expect(canTransition("in_progress", "new")).toBe(false);
    expect(canTransition("rejected", "new")).toBe(false);
  });
});

describe("planStatusChange", () => {
  const NOW = "2026-12-01T10:00:00.000Z";
  it("erster Wechsel weg von Neu setzt first_response_at", () => {
    const plan = planStatusChange({ status: "new", first_response_at: null }, "in_progress", NOW);
    expect(plan.patch).toEqual({ status: "in_progress", first_response_at: NOW });
    expect(plan.event).toEqual({ type: "status_changed", payload: { from: "new", to: "in_progress" } });
  });
  it("vorhandenes first_response_at bleibt unverändert", () => {
    const plan = planStatusChange({ status: "new", first_response_at: "2026-11-30T08:00:00.000Z" }, "rejected", NOW);
    expect(plan.patch).toEqual({ status: "rejected" });
  });
  it("Wechsel aus anderem Status setzt first_response_at nicht", () => {
    const plan = planStatusChange({ status: "in_progress", first_response_at: null }, "done", NOW);
    expect(plan.patch).toEqual({ status: "done" });
  });
  it("nicht erlaubter Wechsel wirft", () => {
    expect(() => planStatusChange({ status: "in_progress", first_response_at: null }, "new", NOW)).toThrow();
    expect(() => planStatusChange({ status: "new", first_response_at: null }, "new", NOW)).toThrow();
  });
});
