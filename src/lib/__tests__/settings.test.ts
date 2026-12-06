import { describe, expect, it } from "vitest";
import { validateCompanySettings, validateService } from "@/lib/settings";

const valid = {
  name: "Gärtnerei Müller",
  contactEmail: "info@mueller.de",
  privacyUrl: "https://mueller.de/datenschutz",
  imprintUrl: "",
  overdueHours: 24,
};

describe("validateCompanySettings", () => {
  it("gültige Eingaben, leere Links werden null", () => {
    const r = validateCompanySettings(valid);
    expect(r).toEqual({
      ok: true,
      value: { name: "Gärtnerei Müller", contactEmail: "info@mueller.de", privacyUrl: "https://mueller.de/datenschutz", imprintUrl: null, overdueHours: 24 },
    });
  });
  it("lehnt javascript:- und http:-Adressen ab", () => {
    expect(validateCompanySettings({ ...valid, privacyUrl: "javascript:alert(1)" }).ok).toBe(false);
    expect(validateCompanySettings({ ...valid, imprintUrl: "http://mueller.de" }).ok).toBe(false);
  });
  it("lehnt leeren Namen und kaputte E-Mail ab", () => {
    expect(validateCompanySettings({ ...valid, name: " " }).ok).toBe(false);
    expect(validateCompanySettings({ ...valid, contactEmail: "kein-mail" }).ok).toBe(false);
  });
  it("Überfälligkeit nur ganzzahlig von 1 bis 168", () => {
    expect(validateCompanySettings({ ...valid, overdueHours: 0 }).ok).toBe(false);
    expect(validateCompanySettings({ ...valid, overdueHours: 169 }).ok).toBe(false);
    expect(validateCompanySettings({ ...valid, overdueHours: 1.5 }).ok).toBe(false);
    expect(validateCompanySettings({ ...valid, overdueHours: 168 }).ok).toBe(true);
    expect(validateCompanySettings({ ...valid, overdueHours: "48" }).ok).toBe(true);
  });
  it("Nicht-Objekt → ungültig", () => {
    expect(validateCompanySettings(null).ok).toBe(false);
  });
});

describe("validateService", () => {
  it("neue Leistung", () => {
    expect(validateService({ name: " Hecke schneiden ", active: true })).toEqual({
      ok: true,
      value: { name: "Hecke schneiden", active: true },
    });
  });
  it("bestehende Leistung mit ID", () => {
    const id = "10000000-0000-0000-0000-00000000000a";
    const r = validateService({ id, name: "Rasen", active: false });
    expect(r.ok && r.value.id).toBe(id);
  });
  it("lehnt leeren oder zu langen Namen und falsche ID ab", () => {
    expect(validateService({ name: "", active: true }).ok).toBe(false);
    expect(validateService({ name: "x".repeat(121), active: true }).ok).toBe(false);
    expect(validateService({ id: "x", name: "A", active: true }).ok).toBe(false);
  });
});
