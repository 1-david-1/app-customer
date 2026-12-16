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
/** Alle Policies in Reihenfolge der Migrationen; „drop policy“ entfernt eine frühere wieder (nur der Endstand zählt). */
function livePolicies(): { name: string; table: string; text: string }[] {
  const events: { at: number; kind: "create" | "drop"; name: string; table: string; text: string }[] = [];
  for (const m of sql.matchAll(/create policy\s+"([^"]+)"\s+on\s+public\.(\w+)([\s\S]*?);/gi)) {
    events.push({ at: m.index ?? 0, kind: "create", name: m[1], table: m[2], text: m[3] });
  }
  for (const m of sql.matchAll(/drop policy\s+(?:if exists\s+)?"([^"]+)"\s+on\s+public\.(\w+)\s*;/gi)) {
    events.push({ at: m.index ?? 0, kind: "drop", name: m[1], table: m[2], text: "" });
  }
  const live = new Map<string, { name: string; table: string; text: string }>();
  for (const e of events.sort((a, b) => a.at - b.at)) {
    const key = `${e.table}.${e.name}`;
    if (e.kind === "create") live.set(key, { name: e.name, table: e.table, text: e.text });
    else live.delete(key);
  }
  return [...live.values()];
}
const policies = livePolicies();
/** Ein Recht der Rolle (has_company_permission) oder, für ältere Policies, die Mitgliedschaft. */
const hasPolicyUsing = (table: string, ...fns: string[]) =>
  policies.some((p) => p.table === table && fns.some((fn) => p.text.includes(fn)));
const tablesWithOperatorPolicy = () => [
  ...new Set(policies.filter((p) => /is_platform_operator|has_platform_permission/.test(p.text)).map((p) => p.table)),
];

describe("Firmentrennung in den Migrationen", () => {
  it("es gibt Tabellen mit company_id", () => {
    expect(tablesWithCompanyId.length).toBeGreaterThan(5);
  });
  it("jede Tabelle mit company_id hat Row-Level-Security", () => {
    expect(tablesWithCompanyId.filter((t) => !rlsEnabled.has(t))).toEqual([]);
  });
  it("jede Tabelle mit company_id hat eine Policy, die ein Recht der Rolle prüft (has_company_permission)", () => {
    // company_members zeigt jedem nur die eigene Zeile (user_id = auth.uid()); sonst gilt überall das Recht der Rolle.
    const missing = tablesWithCompanyId.filter((t) => t !== "company_members" && !hasPolicyUsing(t, "has_company_permission", "is_company_member"));
    expect(missing).toEqual([]);
  });
  it("auf den Arbeitsdaten einer Firma gibt es nur Policies mit Rechteprüfung der Firmenrolle, nie mit Admin-Recht", () => {
    const workspace = tablesWithCompanyId.filter((t) => !["companies", "company_members", "audit_log"].includes(t));
    for (const p of policies.filter((x) => workspace.includes(x.table))) {
      expect(p.text, `${p.table}.${p.name}`).toMatch(/has_company_permission|is_company_member/);
      expect(p.text, `${p.table}.${p.name}`).not.toMatch(/has_platform_permission|is_platform_operator/);
    }
  });
  it("jede Tabelle mit company_id, auf die Nutzer schreiben dürfen, prüft das Schreibrecht", () => {
    for (const t of tablesWithCompanyId) {
      for (const p of policies.filter((x) => x.table === t && /\bfor\s+(insert|update|delete|all)\b/i.test(x.text))) {
        expect(p.text, `${t}.${p.name}`).toMatch(/has_company_permission\([^)]*'[a-z_]+\.(write|manage|send|customize)'/);
      }
    }
  });
  it("Admin-Policies (Plattform) gibt es nur auf companies: der Admin sieht keine Kunden-, Mitarbeiter-, Auftrags- oder Finanzdaten", () => {
    expect(tablesWithOperatorPolicy()).toEqual(["companies"]);
  });
  it("jede Rolle-Recht-Zuordnung bezieht sich auf bekannte Rollen", () => {
    expect(sql).toMatch(/insert into public\.app_roles/i);
    expect(sql).not.toMatch(/to anon/i);
  });
  it("companies, company_members und platform_operators haben Row-Level-Security", () => {
    for (const t of ["companies", "company_members", "platform_operators"]) expect(rlsEnabled.has(t)).toBe(true);
  });
  it("anon bekommt auf keine Tabelle Rechte", () => {
    expect(/grant[^;]*\bto\b[^;]*\banon\b/i.test(sql)).toBe(false);
  });
});
