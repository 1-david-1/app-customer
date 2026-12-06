import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CompanySuspendedError,
  NoCompanyError,
  normalizeMembershipRows,
  resolveMembership,
  type MembershipRow,
} from "../company-membership";

const row = (id: string, status: "active" | "suspended"): MembershipRow => ({
  company_id: id,
  role: "admin",
  companies: { status },
});

describe("resolveMembership", () => {
  it("ohne Mitgliedschaft → NoCompanyError", () => {
    expect(() => resolveMembership([])).toThrow(NoCompanyError);
  });
  it("companies null (RLS) zählt als keine Firma", () => {
    expect(() => resolveMembership([{ company_id: "c1", role: "admin", companies: null }])).toThrow(NoCompanyError);
  });
  it("nur gesperrte Firmen → CompanySuspendedError", () => {
    expect(() => resolveMembership([row("c1", "suspended")])).toThrow(CompanySuspendedError);
  });
  it("aktive Firma gewinnt vor gesperrter", () => {
    expect(resolveMembership([row("c1", "suspended"), row("c2", "active")]).companyId).toBe("c2");
  });
  it("Fehler tragen einen Code", () => {
    expect(new NoCompanyError().code).toBe("NO_COMPANY");
    expect(new CompanySuspendedError().code).toBe("COMPANY_SUSPENDED");
  });
});

describe("normalizeMembershipRows", () => {
  it("nimmt companies als Objekt oder als Liste", () => {
    const rows = normalizeMembershipRows([
      { company_id: "a", role: "admin", companies: { status: "active" } },
      { company_id: "b", role: "admin", companies: [{ status: "suspended" }] },
      { company_id: "c", role: "admin", companies: [] },
      { company_id: "d", role: "admin" },
    ]);
    expect(rows.map((r) => r.companies?.status ?? null)).toEqual(["active", "suspended", null, null]);
  });
  it("unbekannte Eingabe → leere Liste", () => {
    expect(normalizeMembershipRows(null)).toEqual([]);
    expect(normalizeMembershipRows("x")).toEqual([]);
  });
  it("Zeilen mit unbekannter Rolle werden verworfen", () => {
    expect(normalizeMembershipRows([{ company_id: "a", role: "boss", companies: { status: "active" } }])).toEqual([]);
  });
});

describe("Routen", () => {
  it("Route leitet bei fehlender Firma auf /kein-zugang", () => {
    expect(readFileSync("src/routes/_authenticated/route.tsx", "utf8")).toContain("/kein-zugang");
  });
  it("keine offene Registrierung", () => {
    expect(readFileSync("src/routes/auth.tsx", "utf8")).not.toContain("signUp(");
  });
});
