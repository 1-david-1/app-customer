import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMPANY_PERMISSIONS, PLATFORM_PERMISSIONS, ROLE_PERMISSIONS, can, type Role } from "../rbac";

const sql = readFileSync("supabase/migrations/20261212000100_rbac.sql", "utf8");

/** Rechte je Rolle aus der Migration (INSERT INTO role_permissions ... VALUES ('rolle', 'recht')). */
function seededPermissions(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const block = sql.slice(sql.indexOf("INSERT INTO public.role_permissions"));
  for (const m of block.slice(0, block.indexOf(";")).matchAll(/\('([a-z_]+)',\s*'([a-z_.]+)'\)/g)) {
    (out[m[1]] ??= []).push(m[2]);
  }
  return out;
}

describe("Rechte-Katalog", () => {
  it("stimmt mit der Datenbank (role_permissions) überein", () => {
    const seeded = seededPermissions();
    for (const role of Object.keys(ROLE_PERMISSIONS) as Role[]) {
      expect([...(seeded[role] ?? [])].sort()).toEqual([...ROLE_PERMISSIONS[role]].sort());
    }
    expect(Object.keys(seeded).sort()).toEqual(Object.keys(ROLE_PERMISSIONS).sort());
  });

  it("der Admin hat nur Firmen-Rechte (companies.*), keine Rechte auf Kunden, Mitarbeiter, Aufträge oder Finanzen", () => {
    for (const p of ROLE_PERMISSIONS.platform_admin) expect(p.startsWith("companies.")).toBe(true);
    for (const area of ["customers", "orders", "employees", "capacity", "finance", "messages", "categories"]) {
      expect(ROLE_PERMISSIONS.platform_admin.some((p) => p.startsWith(`${area}.`))).toBe(false);
    }
  });

  it("der Firmenbenutzer hat kein Admin-Recht", () => {
    for (const p of PLATFORM_PERMISSIONS) expect(can("company_user", p)).toBe(false);
    for (const p of COMPANY_PERMISSIONS) expect(can("company_user", p)).toBe(true);
    for (const p of COMPANY_PERMISSIONS) expect(can("platform_admin", p)).toBe(false);
  });

  it("ohne Rolle gibt es keine Rechte", () => {
    expect(can(null, "customers.read")).toBe(false);
    expect(can(undefined, "companies.read")).toBe(false);
  });
});
