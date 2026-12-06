import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = "supabase/migrations";
const sql = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(join(DIR, f), "utf8"))
  .join("\n");

/** Tabellen (Name → Rumpf), die in den Migrationen angelegt werden. */
function tables(): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of sql.matchAll(/create table (?:if not exists )?public\.(\w+)\s*\(([\s\S]*?)\n\);/gi)) {
    out.set(m[1], m[2]);
  }
  return out;
}
const tablesWithCompanyId = [...tables()].filter(([, body]) => /\bcompany_id\b/.test(body)).map(([name]) => name);
const rlsEnabled = new Set(
  [...sql.matchAll(/alter table public\.(\w+) enable row level security/gi)].map((m) => m[1]),
);
const policies = [...sql.matchAll(/create policy\s+"[^"]+"\s+on\s+public\.(\w+)([\s\S]*?);/gi)].map((m) => ({
  table: m[1],
  text: m[2],
}));
const hasPolicyUsing = (table: string, fn: string) =>
  policies.some((p) => p.table === table && p.text.includes(fn));
const tablesWithOperatorPolicy = () => [
  ...new Set(policies.filter((p) => p.text.includes("is_platform_operator")).map((p) => p.table)),
];

describe("Firmentrennung in den Migrationen", () => {
  it("es gibt Tabellen mit company_id", () => {
    expect(tablesWithCompanyId.length).toBeGreaterThan(5);
  });
  it("jede Tabelle mit company_id hat Row-Level-Security", () => {
    expect(tablesWithCompanyId.filter((t) => !rlsEnabled.has(t))).toEqual([]);
  });
  it("jede Tabelle mit company_id hat eine Policy mit is_company_member", () => {
    expect(tablesWithCompanyId.filter((t) => !hasPolicyUsing(t, "is_company_member"))).toEqual([]);
  });
  it("Betreiber-Policies gibt es nur auf companies", () => {
    expect(tablesWithOperatorPolicy()).toEqual(["companies"]);
  });
  it("companies, company_members und platform_operators haben Row-Level-Security", () => {
    for (const t of ["companies", "company_members", "platform_operators"]) expect(rlsEnabled.has(t)).toBe(true);
  });
  it("anon bekommt auf keine Tabelle Rechte", () => {
    expect(/grant[^;]*\bto\b[^;]*\banon\b/i.test(sql)).toBe(false);
  });
});
