import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { handleChangeInitialPassword, type ChangePasswordDeps } from "@/lib/server/account.server";
import type { DbClient } from "@/lib/server/db";
import { fakeDb } from "./helpers/fake-db";

const asDb = (d: ReturnType<typeof fakeDb>) => d as unknown as DbClient;
const START = "Start-Passwort-2026";
const NEW = "Mein-eigenes-Passwort-7";

function setup(opts: { pending?: boolean; verify?: (email: string, pw: string) => string | null; failOn?: string } = {}) {
  const db = fakeDb({
    failOn: opts.failOn,
    tables: {
      company_members: [{ company_id: "c1", user_id: "u1", role: "company_user", must_change_password: opts.pending ?? true }],
    },
  });
  const setPassword = vi.fn(async () => ({}) as { error?: string });
  const notify = vi.fn(async () => {});
  const deps: ChangePasswordDeps = {
    db: asDb(db),
    userId: "u1",
    email: "chef@mueller.de",
    verifyPassword: async (email, pw) => (opts.verify ? opts.verify(email, pw) : pw === START ? "u1" : null),
    setPassword,
    notify,
  };
  return { db, deps, setPassword, notify };
}

describe("handleChangeInitialPassword", () => {
  it("Erfolg: neues Passwort gesetzt, Zugang freigeschaltet, Protokoll und Hinweis", async () => {
    const { db, deps, setPassword, notify } = setup();
    await expect(handleChangeInitialPassword(deps, { currentPassword: START, newPassword: NEW })).resolves.toEqual({ ok: true });
    expect(setPassword).toHaveBeenCalledWith("u1", NEW);
    expect(db.tables.company_members[0].must_change_password).toBe(false);
    expect(db.tables.audit_log[0]).toMatchObject({ company_id: "c1", actor_id: "u1", action: "first_password_set" });
    expect(notify).toHaveBeenCalledWith("c1");
  });

  it("das neue Passwort steht nirgends in der Datenbank oder im Protokoll", async () => {
    const { db, deps } = setup();
    await handleChangeInitialPassword(deps, { currentPassword: START, newPassword: NEW });
    expect(JSON.stringify(db.tables)).not.toContain(NEW);
    expect(JSON.stringify(db.calls)).not.toContain(NEW);
  });

  it("falsches bisheriges Passwort → Fehler, Zugang bleibt gesperrt", async () => {
    const { db, deps, setPassword } = setup();
    await expect(handleChangeInitialPassword(deps, { currentPassword: "falsch-falsch-1", newPassword: NEW })).rejects.toThrow("stimmt nicht");
    expect(setPassword).not.toHaveBeenCalled();
    expect(db.tables.company_members[0].must_change_password).toBe(true);
  });

  it("Passwort eines anderen Nutzers zählt nicht", async () => {
    const { db, deps, setPassword } = setup({ verify: (_e, pw) => (pw === START ? "anderer-nutzer" : null) });
    await expect(handleChangeInitialPassword(deps, { currentPassword: START, newPassword: NEW })).rejects.toThrow("stimmt nicht");
    expect(setPassword).not.toHaveBeenCalled();
    expect(db.tables.company_members[0].must_change_password).toBe(true);
  });

  it("neues Passwort gleich dem bisherigen oder zu schwach → Fehler", async () => {
    const { deps, setPassword } = setup();
    await expect(handleChangeInitialPassword(deps, { currentPassword: START, newPassword: START })).rejects.toThrow("unterscheiden");
    await expect(handleChangeInitialPassword(deps, { currentPassword: START, newPassword: "kurz" })).rejects.toThrow("mindestens");
    await expect(handleChangeInitialPassword(deps, { currentPassword: START, newPassword: "a".repeat(73) })).rejects.toThrow("zu lang");
    await expect(handleChangeInitialPassword(deps, { currentPassword: "", newPassword: NEW })).rejects.toThrow("bisheriges");
    expect(setPassword).not.toHaveBeenCalled();
  });

  it("schon geändert → kein erneuter Wechsel über diesen Weg", async () => {
    const { deps, setPassword } = setup({ pending: false });
    await expect(handleChangeInitialPassword(deps, { currentPassword: START, newPassword: NEW })).rejects.toThrow("schon geändert");
    expect(setPassword).not.toHaveBeenCalled();
  });

  it("Konto ohne Firma → Fehler", async () => {
    const db = fakeDb();
    const { deps } = setup();
    await expect(handleChangeInitialPassword({ ...deps, db: asDb(db) }, { currentPassword: START, newPassword: NEW })).rejects.toThrow("keiner Firma");
  });

  it("Passwort kann nicht gesetzt werden → Zugang bleibt gesperrt", async () => {
    const { db, deps } = setup();
    deps.setPassword = async () => ({ error: "Dienst gestört" });
    await expect(handleChangeInitialPassword(deps, { currentPassword: START, newPassword: NEW })).rejects.toThrow("nicht gespeichert");
    expect(db.tables.company_members[0].must_change_password).toBe(true);
  });

  it("Wiederholung nach halb fertigem Versuch: neues Passwort gilt schon → nur noch freischalten", async () => {
    const { db, deps, setPassword } = setup({ verify: (_e, pw) => (pw === NEW ? "u1" : null) });
    await expect(handleChangeInitialPassword(deps, { currentPassword: START, newPassword: NEW })).resolves.toEqual({ ok: true });
    expect(setPassword).not.toHaveBeenCalled();
    expect(db.tables.company_members[0].must_change_password).toBe(false);
  });

  it("Hinweis-Mail darf scheitern, ohne den Wechsel zu verhindern", async () => {
    const { db, deps } = setup();
    deps.notify = async () => {
      throw new Error("Mail kaputt");
    };
    await expect(handleChangeInitialPassword(deps, { currentPassword: START, newPassword: NEW })).resolves.toEqual({ ok: true });
    expect(db.tables.company_members[0].must_change_password).toBe(false);
  });

  it("Protokollfehler verhindert den Wechsel nicht", async () => {
    const { db, deps } = setup({ failOn: "audit_log" });
    await expect(handleChangeInitialPassword(deps, { currentPassword: START, newPassword: NEW })).resolves.toEqual({ ok: true });
    expect(db.tables.company_members[0].must_change_password).toBe(false);
  });
});

describe("account.functions", () => {
  const source = readFileSync("src/lib/account.functions.ts", "utf8");
  it("ist nur für angemeldete Nutzer und begrenzt die Versuche", () => {
    expect(source).toContain("requireSupabaseAuth");
    expect(source).toContain("checkRateLimit");
    expect(source.match(/createServerFn\(/g)).toHaveLength(1);
  });
  it("nimmt die E-Mail aus der Sitzung, nicht aus der Eingabe", () => {
    expect(source).toContain("context.claims.email");
    expect(source).not.toMatch(/data\.email/);
  });
});
