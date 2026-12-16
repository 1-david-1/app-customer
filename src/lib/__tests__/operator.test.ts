import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { DbClient } from "@/lib/server/db";
import { handleCreateCompany, makeUserCreator, type CreateCompanyDeps } from "@/lib/server/operator.server";
import { validateUpdateCompany } from "../company-admin";
import { fakeDb } from "./helpers/fake-db";

const asDb = (d: ReturnType<typeof fakeDb>) => d as unknown as DbClient;
const PASSWORD = "Start-Passwort-2026";
const input = { name: "Gärtnerei Müller", adminEmail: "chef@mueller.de", password: PASSWORD };

function deps(db: ReturnType<typeof fakeDb>, over: Partial<CreateCompanyDeps> = {}): CreateCompanyDeps & { deleted: string[] } {
  const deleted: string[] = [];
  return {
    db: asDb(db),
    actorId: "admin-1",
    createUser: async () => ({ userId: "user-1" }),
    deleteUser: async (id) => void deleted.push(id),
    ...over,
    deleted,
  };
}

describe("handleCreateCompany", () => {
  it("Erfolg: Firma, Zugang mit Passwortwechsel-Pflicht und Protokolleintrag", async () => {
    const db = fakeDb();
    const createUser = vi.fn(async () => ({ userId: "user-1" }));
    const r = await handleCreateCompany(deps(db, { createUser }), { ...input, contactPerson: " Frau Müller ", contactPhone: "0761 123" });
    expect(r.slug).toBe("gaertnerei-mueller");
    expect(createUser).toHaveBeenCalledWith("chef@mueller.de", PASSWORD);
    expect(db.tables.companies[0]).toMatchObject({
      name: "Gärtnerei Müller",
      contact_email: "chef@mueller.de",
      contact_person: "Frau Müller",
      contact_phone: "0761 123",
    });
    expect(db.tables.company_members[0]).toMatchObject({
      company_id: r.companyId,
      user_id: "user-1",
      role: "company_user",
      must_change_password: true,
    });
    expect(db.tables.audit_log[0]).toMatchObject({ company_id: r.companyId, actor_id: "admin-1", action: "company_created" });
  });

  it("Ansprechperson ist optional", async () => {
    const db = fakeDb();
    await handleCreateCompany(deps(db), input);
    expect(db.tables.companies[0]).toMatchObject({ contact_person: null, contact_phone: null });
  });

  it("das Startpasswort wird nirgends gespeichert oder protokolliert", async () => {
    const db = fakeDb();
    await handleCreateCompany(deps(db), input);
    expect(JSON.stringify(db.tables)).not.toContain(PASSWORD);
    expect(JSON.stringify(db.calls)).not.toContain(PASSWORD);
  });

  it("Fehlermeldungen verraten das Passwort nicht", async () => {
    const db = fakeDb();
    const err = await handleCreateCompany(deps(db, { createUser: async () => ({ error: "kaputt" }) }), input).catch((e: Error) => e);
    expect((err as Error).message).not.toContain(PASSWORD);
  });

  it("Konto kann nicht angelegt werden → Firma wird entfernt", async () => {
    const db = fakeDb();
    await expect(handleCreateCompany(deps(db, { createUser: async () => ({ error: "Dienst nicht erreichbar" }) }), input)).rejects.toThrow(
      "Dienst nicht erreichbar",
    );
    expect(db.tables.companies).toHaveLength(0);
    expect(db.tables.company_members ?? []).toHaveLength(0);
  });

  it("E-Mail schon registriert → klare Meldung, nichts angelegt, bestehendes Konto bleibt unberührt", async () => {
    const db = fakeDb();
    const d = deps(db, { createUser: async () => ({ error: "Konto existiert bereits", exists: true }) });
    await expect(handleCreateCompany(d, input)).rejects.toThrow("schon ein Konto");
    expect(db.tables.companies).toHaveLength(0);
    expect(d.deleted).toEqual([]);
  });

  it("Zugang kann der Firma nicht zugeordnet werden → neues Konto UND Firma werden entfernt", async () => {
    const db = fakeDb({ failOn: "company_members" });
    const d = deps(db);
    await expect(handleCreateCompany(d, input)).rejects.toThrow();
    expect(db.tables.companies).toHaveLength(0);
    expect(d.deleted).toEqual(["user-1"]);
  });

  it("Namensdoppel bekommt eine eindeutige Adresse", async () => {
    const db = fakeDb({ tables: { companies: [{ id: "x", slug: "gaertnerei-mueller", name: "Andere" }] } });
    const r = await handleCreateCompany(deps(db), input);
    expect(r.slug).toBe("gaertnerei-mueller-2");
  });

  it("ungültige Eingabe → Fehler, nichts gespeichert, kein Konto", async () => {
    const db = fakeDb();
    const createUser = vi.fn(async () => ({ userId: "u" }));
    const d = deps(db, { createUser });
    await expect(handleCreateCompany(d, { ...input, name: " " })).rejects.toThrow("Firmennamen");
    await expect(handleCreateCompany(d, { ...input, adminEmail: "kein-mail" })).rejects.toThrow("E-Mail");
    await expect(handleCreateCompany(d, { ...input, password: "kurz" })).rejects.toThrow("mindestens");
    await expect(handleCreateCompany(d, { ...input, password: "a".repeat(80) })).rejects.toThrow("zu lang");
    await expect(handleCreateCompany(d, { ...input, contactPerson: "x".repeat(121) })).rejects.toThrow("Ansprechperson");
    await expect(handleCreateCompany(d, { ...input, contactPhone: "1".repeat(41) })).rejects.toThrow("Telefon");
    expect(db.calls).toEqual([]);
    expect(createUser).not.toHaveBeenCalled();
  });

  it("Protokollfehler stoppt das Anlegen nicht", async () => {
    const db = fakeDb({ failOn: "audit_log" });
    const r = await handleCreateCompany(deps(db), input);
    expect(db.tables.companies).toHaveLength(1);
    expect(r.companyId).toBe(db.tables.companies[0].id);
  });
});

describe("makeUserCreator", () => {
  const admin = (result: { data: { user: { id: string } | null }; error: { message: string; status?: number; code?: string } | null }) => ({
    auth: { admin: { createUser: vi.fn(async () => result), deleteUser: vi.fn(async () => ({ error: null })) } },
  });

  it("legt das Konto mit bestätigter E-Mail an", async () => {
    const a = admin({ data: { user: { id: "u9" } }, error: null });
    expect(await makeUserCreator(a)("a@b.de", PASSWORD)).toEqual({ userId: "u9" });
    expect(a.auth.admin.createUser).toHaveBeenCalledWith({ email: "a@b.de", password: PASSWORD, email_confirm: true });
  });
  it("erkennt ein vorhandenes Konto (Fehlercode, Status 422 oder Text)", async () => {
    for (const error of [{ message: "x", code: "email_exists" }, { message: "x", status: 422 }, { message: "User already registered" }]) {
      expect(await makeUserCreator(admin({ data: { user: null }, error }))("a@b.de", PASSWORD)).toMatchObject({ exists: true });
    }
  });
  it("andere Fehler sind kein vorhandenes Konto", async () => {
    expect(await makeUserCreator(admin({ data: { user: null }, error: { message: "Netzwerk", status: 500 } }))("a@b.de", PASSWORD)).toEqual({
      error: "Netzwerk",
      exists: false,
    });
  });
});

describe("validateUpdateCompany", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  it("nimmt Name, Ansprechperson und Telefon", () => {
    expect(validateUpdateCompany({ companyId: id, name: " Neu ", contactPerson: "", contactPhone: "123" })).toEqual({
      companyId: id,
      name: "Neu",
      contactPerson: null,
      contactPhone: "123",
    });
  });
  it("lehnt ungültige Eingaben ab und ignoriert andere Felder (z. B. E-Mail, Status)", () => {
    expect(() => validateUpdateCompany({ companyId: "x", name: "A" })).toThrow();
    expect(() => validateUpdateCompany({ companyId: id, name: "" })).toThrow();
    const r = validateUpdateCompany({ companyId: id, name: "A", status: "suspended", contactEmail: "x@y.de" } as never);
    expect(Object.keys(r).sort()).toEqual(["companyId", "contactPerson", "contactPhone", "name"]);
  });
});

describe("Admin-Funktionen: Trennung der Rollen", () => {
  const functionsSource = readFileSync("src/lib/operator.functions.ts", "utf8");
  const serverSource = readFileSync("src/lib/server/operator.server.ts", "utf8");
  const all = functionsSource + serverSource;

  it("jede Server-Funktion verlangt ein Admin-Recht (companies.*)", () => {
    const functions = functionsSource.match(/createServerFn\(/g)?.length ?? 0;
    const guarded = functionsSource.match(/\.middleware\(\[requirePlatformPermission\("companies\.(read|create|manage)"\)\]\)/g)?.length ?? 0;
    expect(functions).toBeGreaterThan(4);
    expect(guarded).toBe(functions);
  });

  it("der Admin-Bereich liest und schreibt keine Daten aus dem Arbeitsbereich der Firmen", () => {
    const forbidden = [
      "customers", "customer_categories", "customer_images", "customer_messages", "categories", "inquiries", "inquiry_events",
      "inquiry_photos", "appointments", "employees", "employee_assignments", "employee_absences", "payments", "company_settings",
      "email_outbox", "services",
    ];
    for (const table of forbidden) expect(all).not.toContain(`from("${table}")`);
    // Erlaubt sind nur Firmen-Datensätze, Zugänge (nur Zuordnung und Passwort-Status) und das Protokoll.
    const used = [...all.matchAll(/\.from\("([a-z_]+)"\)/g)].map((m) => m[1]);
    expect([...new Set(used)].sort()).toEqual(["audit_log", "companies", "company_members"]);
  });

  it("der Admin kann kein Passwort setzen, auslesen oder per Link übernehmen", () => {
    for (const word of ["updateUserById", "generateLink", "signInWithPassword", "admin.listUsers"]) expect(all).not.toContain(word);
    // Nur dieser Weg: eine E-Mail an die Firma, mit der sie selbst ein Passwort setzt.
    expect(functionsSource).toContain("resetPasswordForEmail");
    // Das Passwort kommt nur beim Anlegen vor und geht ausschließlich an die Konto-Anlage.
    expect(functionsSource).not.toMatch(/password[^\n]*(select|return)/i);
  });

  it("die Firmenliste gibt keine Passwörter oder Nutzerdaten zurück", () => {
    const list = functionsSource.slice(functionsSource.indexOf("export const listCompanies"), functionsSource.indexOf("export const createCompany"));
    expect(list).not.toContain("auth.admin");
    expect(list).toContain("must_change_password");
  });
});
