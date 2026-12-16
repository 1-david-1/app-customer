import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CompanySuspendedError,
  NoCompanyError,
  PasswordChangeRequiredError,
  normalizeMembershipRows,
  operatorRedirect,
  resolveMembership,
  type MembershipRow,
} from "../company-membership";

const row = (id: string, status: "active" | "suspended", mustChange = false): MembershipRow => ({
  company_id: id,
  role: "company_user",
  must_change_password: mustChange,
  companies: { status },
});

describe("resolveMembership", () => {
  it("ohne Mitgliedschaft → NoCompanyError", () => {
    expect(() => resolveMembership([])).toThrow(NoCompanyError);
  });
  it("companies null (RLS) zählt als keine Firma", () => {
    expect(() => resolveMembership([{ company_id: "c1", role: "company_user", must_change_password: false, companies: null }])).toThrow(NoCompanyError);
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
    expect(new PasswordChangeRequiredError().code).toBe("PASSWORD_CHANGE_REQUIRED");
  });
  it("liefert Firma und Rolle", () => {
    expect(resolveMembership([row("c1", "active")])).toEqual({ companyId: "c1", role: "company_user" });
  });
  it("Startpasswort noch nicht geändert → PasswordChangeRequiredError, auch wenn die Datenbank die Firma verbirgt", () => {
    expect(() => resolveMembership([row("c1", "active", true)])).toThrow(PasswordChangeRequiredError);
    expect(() =>
      resolveMembership([{ company_id: "c1", role: "company_user", must_change_password: true, companies: null }]),
    ).toThrow(PasswordChangeRequiredError);
  });
  it("der Passwortwechsel geht vor „gesperrt“", () => {
    expect(() => resolveMembership([row("c1", "suspended", true)])).toThrow(PasswordChangeRequiredError);
  });
});

describe("normalizeMembershipRows", () => {
  it("nimmt companies als Objekt oder als Liste", () => {
    const rows = normalizeMembershipRows([
      { company_id: "a", role: "company_user", companies: { status: "active" } },
      { company_id: "b", role: "company_user", companies: [{ status: "suspended" }] },
      { company_id: "c", role: "company_user", companies: [] },
      { company_id: "d", role: "company_user" },
    ]);
    expect(rows.map((r) => r.companies?.status ?? null)).toEqual(["active", "suspended", null, null]);
  });
  it("unbekannte Eingabe → leere Liste", () => {
    expect(normalizeMembershipRows(null)).toEqual([]);
    expect(normalizeMembershipRows("x")).toEqual([]);
  });
  it("Zeilen mit unbekannter Rolle werden verworfen (auch die frühere Rolle „admin“ und die Admin-Rolle der Plattform)", () => {
    for (const role of ["boss", "admin", "platform_admin"]) {
      expect(normalizeMembershipRows([{ company_id: "a", role, companies: { status: "active" } }])).toEqual([]);
    }
  });
  it("das Passwort-Flag wird übernommen und ist nur bei true gesetzt", () => {
    const rows = normalizeMembershipRows([
      { company_id: "a", role: "company_user", must_change_password: true, companies: null },
      { company_id: "b", role: "company_user", must_change_password: "true", companies: null },
      { company_id: "c", role: "company_user", companies: null },
    ]);
    expect(rows.map((r) => r.must_change_password)).toEqual([true, false, false]);
  });
});

describe("Routen", () => {
  it("Route leitet bei fehlender Firma auf /kein-zugang", () => {
    expect(readFileSync("src/routes/_authenticated/route.tsx", "utf8")).toContain("/kein-zugang");
  });
  it("Route leitet bei nötigem Passwortwechsel auf /passwort-aendern", () => {
    expect(readFileSync("src/routes/_authenticated/route.tsx", "utf8")).toContain("/passwort-aendern");
  });
  it("keine offene Registrierung", () => {
    expect(readFileSync("src/routes/auth.tsx", "utf8")).not.toContain("signUp(");
  });
});

describe("operatorRedirect (Plattform-Admin ohne Firma)", () => {
  it("schickt den Admin von jeder Firmenseite in den Admin-Bereich", () => {
    for (const path of ["/dashboard", "/kunden", "/finanzen", "/posteingang", "/einstellungen", "/anfragen/neu"]) {
      expect(operatorRedirect(path)).toBe("/operator");
    }
  });
  it("lässt den Admin im Admin-Bereich (keine Endlos-Weiterleitung)", () => {
    expect(operatorRedirect("/operator")).toBeNull();
    expect(operatorRedirect("/operator/firmen")).toBeNull();
  });
  it("hält ähnlich beginnende Pfade nicht für den Admin-Bereich", () => {
    expect(operatorRedirect("/operatorx")).toBe("/operator");
  });
});
