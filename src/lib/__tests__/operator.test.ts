import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { DbClient } from "@/lib/server/db";
import { handleCreateCompany, type CreateCompanyDeps } from "@/lib/server/operator.server";
import { fakeDb } from "./helpers/fake-db";

const asDb = (d: ReturnType<typeof fakeDb>) => d as unknown as DbClient;
const input = { name: "Gärtnerei Müller", adminEmail: "chef@mueller.de" };
const deps = (db: ReturnType<typeof fakeDb>, over: Partial<CreateCompanyDeps> = {}): CreateCompanyDeps => ({
  db: asDb(db),
  actorId: "op-1",
  inviteByEmail: async () => ({ userId: "user-1", existing: false }),
  ...over,
});

describe("handleCreateCompany", () => {
  it("Erfolg → Firma, Mitgliedschaft und audit_log-Eintrag vorhanden", async () => {
    const db = fakeDb();
    const r = await handleCreateCompany(deps(db), input);
    expect(r).toMatchObject({ slug: "gaertnerei-mueller", existingUser: false });
    expect(db.tables.companies).toHaveLength(1);
    expect(db.tables.companies[0]).toMatchObject({ name: "Gärtnerei Müller", slug: "gaertnerei-mueller", contact_email: "chef@mueller.de" });
    expect(db.tables.company_members).toHaveLength(1);
    expect(db.tables.company_members[0]).toMatchObject({ company_id: r.companyId, user_id: "user-1", role: "admin" });
    expect(db.tables.audit_log[0]).toMatchObject({ company_id: r.companyId, actor_id: "op-1", action: "company_created" });
  });

  it("Einladung scheitert → Firma wird entfernt und Fehler geworfen", async () => {
    const db = fakeDb();
    await expect(
      handleCreateCompany(deps(db, { inviteByEmail: async () => ({ error: "SMTP kaputt" }) }), input),
    ).rejects.toThrow("SMTP kaputt");
    expect(db.tables.companies).toHaveLength(0);
    expect(db.tables.company_members ?? []).toHaveLength(0);
  });

  it("Mitgliedschaft kann nicht gespeichert werden → Firma wird entfernt", async () => {
    const db = fakeDb({ failOn: "company_members" });
    await expect(handleCreateCompany(deps(db), input)).rejects.toThrow();
    expect(db.tables.companies).toHaveLength(0);
  });

  it("bestehendes Konto wird zugeordnet und gemeldet", async () => {
    const db = fakeDb();
    const r = await handleCreateCompany(deps(db, { inviteByEmail: async () => ({ userId: "alt", existing: true }) }), input);
    expect(r.existingUser).toBe(true);
  });

  it("Namensdoppel bekommt eine eindeutige Adresse", async () => {
    const db = fakeDb({ tables: { companies: [{ id: "x", slug: "gaertnerei-mueller", name: "Andere" }] } });
    const r = await handleCreateCompany(deps(db), input);
    expect(r.slug).toBe("gaertnerei-mueller-2");
  });

  it("ungültige Eingabe → Fehler, nichts gespeichert", async () => {
    const db = fakeDb();
    await expect(handleCreateCompany(deps(db), { name: " ", adminEmail: "x" })).rejects.toThrow();
    await expect(handleCreateCompany(deps(db), { name: "A", adminEmail: "kein-mail" })).rejects.toThrow();
    expect(db.calls).toEqual([]);
  });

  it("Protokollfehler stoppt das Anlegen nicht", async () => {
    const db = fakeDb({ failOn: "audit_log" });
    const r = await handleCreateCompany(deps(db), input);
    expect(db.tables.companies).toHaveLength(1);
    expect(r.companyId).toBe(db.tables.companies[0].id);
  });
});

describe("Betreiber-Funktionen", () => {
  const source = readFileSync("src/lib/operator.functions.ts", "utf8");
  it("jede Server-Funktion ist durch requireOperatorAuth geschützt", () => {
    const functions = source.match(/createServerFn\(/g)?.length ?? 0;
    const guarded = source.match(/\.middleware\(\[requireOperatorAuth\]\)/g)?.length ?? 0;
    expect(functions).toBeGreaterThan(2);
    expect(guarded).toBe(functions);
  });
  it("der Betreiber-Bereich liest keine Kunden- oder Anfragedaten", () => {
    const all = source + readFileSync("src/lib/server/operator.server.ts", "utf8");
    expect(/from\("(customers|inquiries|inquiry_events|inquiry_photos|appointments)"\)/.test(all)).toBe(false);
  });
});
