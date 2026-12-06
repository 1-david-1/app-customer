import { describe, expect, it } from "vitest";
import {
  findConflicts,
  groupByBerlinDay,
  parseBerlinLocal,
  statusAfterAppointment,
  validateAppointment,
  validateRange,
} from "@/lib/appointments";
import type { DbClient } from "@/lib/server/db";
import { handleCreateAppointment } from "@/lib/server/appointments.server";
import { fakeDb } from "./helpers/fake-db";

const asDb = (d: ReturnType<typeof fakeDb>) => d as unknown as DbClient;
const INQ = "40000000-0000-0000-0000-00000000000a";
const NOW = new Date("2026-12-01T08:00:00.000Z");
const input = { inquiryId: INQ, starts_at: "2026-12-02T09:00:00.000Z", ends_at: "2026-12-02T10:00:00.000Z", note: "Hecke" };
const deps = (db: ReturnType<typeof fakeDb>) => ({ db: asDb(db), companyId: "c1", actorId: "u1", now: NOW });

describe("validateRange", () => {
  it("Ende vor oder gleich Start → Meldung", () => {
    expect(validateRange({ starts_at: "2026-12-01T10:00:00Z", ends_at: "2026-12-01T09:00:00Z" })).toBeTruthy();
    expect(validateRange({ starts_at: "2026-12-01T10:00:00Z", ends_at: "2026-12-01T10:00:00Z" })).toBeTruthy();
  });
  it("gültiger Bereich → null", () => {
    expect(validateRange({ starts_at: "2026-12-01T10:00:00Z", ends_at: "2026-12-01T11:00:00Z" })).toBeNull();
  });
  it("ungültige Zeiten → Meldung", () => {
    expect(validateRange({ starts_at: "kein Datum", ends_at: "2026-12-01T11:00:00Z" })).toBeTruthy();
  });
});

describe("findConflicts", () => {
  const a = [{ id: "a", starts_at: "2026-12-01T09:00:00Z", ends_at: "2026-12-01T10:00:00Z" }];
  it("Überlappung gefunden", () => {
    expect(findConflicts(a, { starts_at: "2026-12-01T09:30:00Z", ends_at: "2026-12-01T10:30:00Z" })).toEqual(["a"]);
  });
  it("Aneinanderstoßen ist kein Konflikt", () => {
    expect(findConflicts(a, { starts_at: "2026-12-01T10:00:00Z", ends_at: "2026-12-01T11:00:00Z" })).toEqual([]);
    expect(findConflicts(a, { starts_at: "2026-12-01T08:00:00Z", ends_at: "2026-12-01T09:00:00Z" })).toEqual([]);
  });
  it("umschließender Termin ist ein Konflikt", () => {
    expect(findConflicts(a, { starts_at: "2026-12-01T08:00:00Z", ends_at: "2026-12-01T12:00:00Z" })).toEqual(["a"]);
  });
});

describe("groupByBerlinDay", () => {
  it("Berliner Tag statt UTC", () => {
    // Review Focus 5: 22:30 UTC am 30.6. ist 00:30 am 1.7. in Berlin (Sommerzeit)
    const m = groupByBerlinDay([{ starts_at: "2026-06-30T22:30:00Z", ends_at: "2026-06-30T23:30:00Z" }]);
    expect([...m.keys()]).toEqual(["2026-07-01"]);
  });
  it("Winterzeit: 23:30 UTC am 30.11. ist 00:30 am 1.12.", () => {
    const m = groupByBerlinDay([{ starts_at: "2026-11-30T23:30:00Z", ends_at: "2026-12-01T00:30:00Z" }]);
    expect([...m.keys()]).toEqual(["2026-12-01"]);
  });
  it("sortiert nach Start und gruppiert", () => {
    const m = groupByBerlinDay([
      { starts_at: "2026-12-03T09:00:00Z", ends_at: "2026-12-03T10:00:00Z" },
      { starts_at: "2026-12-02T09:00:00Z", ends_at: "2026-12-02T10:00:00Z" },
      { starts_at: "2026-12-02T07:00:00Z", ends_at: "2026-12-02T08:00:00Z" },
    ]);
    expect([...m.keys()]).toEqual(["2026-12-02", "2026-12-03"]);
    expect(m.get("2026-12-02")?.map((t) => t.starts_at)).toEqual(["2026-12-02T07:00:00Z", "2026-12-02T09:00:00Z"]);
  });
});

describe("statusAfterAppointment", () => {
  it("new, in_progress, offer_sent → appointment_set, sonst unverändert", () => {
    expect(statusAfterAppointment("new")).toBe("appointment_set");
    expect(statusAfterAppointment("in_progress")).toBe("appointment_set");
    expect(statusAfterAppointment("offer_sent")).toBe("appointment_set");
    expect(statusAfterAppointment("done")).toBe("done");
    expect(statusAfterAppointment("rejected")).toBe("rejected");
    expect(statusAfterAppointment("appointment_set")).toBe("appointment_set");
  });
});

describe("parseBerlinLocal", () => {
  it("Sommerzeit", () => {
    expect(parseBerlinLocal("2026-07-01T00:30")?.toISOString()).toBe("2026-06-30T22:30:00.000Z");
  });
  it("Winterzeit", () => {
    expect(parseBerlinLocal("2026-12-01T10:00")?.toISOString()).toBe("2026-12-01T09:00:00.000Z");
  });
  it("ungültig → null", () => {
    expect(parseBerlinLocal("morgen")).toBeNull();
    expect(parseBerlinLocal("")).toBeNull();
  });
});

describe("validateAppointment", () => {
  it("gültig und normalisiert auf ISO", () => {
    const r = validateAppointment({ ...input, starts_at: "2026-12-02T10:00:00+01:00", ends_at: "2026-12-02T11:00:00+01:00" });
    expect(r.ok && r.value.starts_at).toBe("2026-12-02T09:00:00.000Z");
  });
  it("lehnt kaputte ID, falsche Zeiten und zu lange Notiz ab", () => {
    expect(validateAppointment({ ...input, inquiryId: "x" }).ok).toBe(false);
    expect(validateAppointment({ ...input, ends_at: input.starts_at }).ok).toBe(false);
    expect(validateAppointment({ ...input, note: "x".repeat(501) }).ok).toBe(false);
  });
});

describe("handleCreateAppointment", () => {
  const inquiry = (over = {}) => ({ id: INQ, company_id: "c1", status: "offer_sent", first_response_at: "2026-11-30T08:00:00.000Z", ...over });

  it("legt den Termin an, setzt den Status und schreibt die Ereignisse", async () => {
    const db = fakeDb({ tables: { inquiries: [inquiry()] } });
    const r = await handleCreateAppointment(deps(db), input);
    expect(r.conflicts).toEqual([]);
    expect(db.tables.appointments).toHaveLength(1);
    expect(db.tables.appointments[0]).toMatchObject({ company_id: "c1", inquiry_id: INQ, note: "Hecke" });
    expect(db.tables.inquiries[0].status).toBe("appointment_set");
    expect(db.tables.inquiry_events.map((e) => e.type)).toEqual(["status_changed", "appointment_created"]);
  });

  it("Konflikte sind eine Warnung: Termin wird trotzdem angelegt", async () => {
    const db = fakeDb({
      tables: {
        inquiries: [inquiry()],
        appointments: [{ id: "alt", company_id: "c1", inquiry_id: "x", starts_at: "2026-12-02T09:30:00.000Z", ends_at: "2026-12-02T10:30:00.000Z" }],
      },
    });
    const r = await handleCreateAppointment(deps(db), input);
    expect(r.conflicts).toEqual(["alt"]);
    expect(db.tables.appointments).toHaveLength(2);
  });

  it("Termine anderer Firmen zählen nicht als Konflikt", async () => {
    const db = fakeDb({
      tables: {
        inquiries: [inquiry()],
        appointments: [{ id: "fremd", company_id: "c2", inquiry_id: "x", starts_at: "2026-12-02T09:00:00.000Z", ends_at: "2026-12-02T10:00:00.000Z" }],
      },
    });
    expect((await handleCreateAppointment(deps(db), input)).conflicts).toEqual([]);
  });

  it("neue Anfrage → Status appointment_set und first_response_at gesetzt", async () => {
    const db = fakeDb({ tables: { inquiries: [inquiry({ status: "new", first_response_at: null })] } });
    await handleCreateAppointment(deps(db), input);
    expect(db.tables.inquiries[0]).toMatchObject({ status: "appointment_set", first_response_at: NOW.toISOString() });
  });

  it("erledigte Anfrage → Status bleibt, kein Statusereignis", async () => {
    const db = fakeDb({ tables: { inquiries: [inquiry({ status: "done" })] } });
    await handleCreateAppointment(deps(db), input);
    expect(db.tables.inquiries[0].status).toBe("done");
    expect(db.tables.inquiry_events.map((e) => e.type)).toEqual(["appointment_created"]);
  });

  it("fremde oder unbekannte Anfrage → Fehler, kein Termin", async () => {
    const db = fakeDb({ tables: { inquiries: [inquiry({ company_id: "c2" })] } });
    await expect(handleCreateAppointment(deps(db), input)).rejects.toThrow("Anfrage nicht gefunden");
    expect(db.tables.appointments ?? []).toHaveLength(0);
  });

  it("Speicherfehler → Fehler, Status unverändert", async () => {
    const db = fakeDb({ failOn: "appointments", tables: { inquiries: [inquiry()] } });
    await expect(handleCreateAppointment(deps(db), input)).rejects.toThrow();
    expect(db.tables.inquiries[0].status).toBe("offer_sent");
  });
});
