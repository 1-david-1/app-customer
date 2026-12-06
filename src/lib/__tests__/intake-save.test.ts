import { describe, expect, it } from "vitest";
import type { DbClient } from "@/lib/server/db";
import type { InquiryInput } from "@/lib/inquiry-intake";
import {
  IntakeSaveError,
  afterSave,
  handleSubmit,
  saveInquiry,
  type SubmitDeps,
} from "@/lib/server/intake.server";
import { fakeDb } from "./helpers/fake-db";

const asDb = (d: ReturnType<typeof fakeDb>) => d as unknown as DbClient;
const COMPANY = { id: "c1", name: "Gärtnerei Müller", contactEmail: "info@mueller.de" };
const JPEG_URL = "data:image/jpeg;base64," + btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2));
const input = (over: Partial<InquiryInput> = {}): InquiryInput => ({
  name: "Anna Beispiel",
  email: "Anna@Beispiel.de",
  description: "Hecke schneiden",
  honeypot: "",
  photos: [],
  ...over,
});
const rawForm = { name: "Anna Beispiel", email: "anna@beispiel.de", description: "Hecke schneiden" };

describe("saveInquiry", () => {
  it("speichert zuerst und reiht keine E-Mail ein", async () => {
    const db = fakeDb();
    await saveInquiry(asDb(db), "c1", input(), "ok");
    expect(db.calls).toEqual(["select:customers", "insert:customers", "insert:inquiries", "insert:inquiry_events"]);
    expect(db.calls).not.toContain("insert:email_outbox");
  });

  it("liefert Referenz, Kunden-ID und Prüfstatus", async () => {
    const db = fakeDb();
    const saved = await saveInquiry(asDb(db), "c1", input(), "needs_review");
    expect(saved.reference).toMatch(/^\d{6}-[A-Z2-9]{4}$/);
    expect(saved.customerId).toBe(db.tables.customers[0].id);
    expect(saved.reviewState).toBe("needs_review");
    expect(db.tables.inquiries[0]).toMatchObject({
      company_id: "c1",
      review_state: "needs_review",
      source: "form",
      status: "new",
    });
  });

  it("gleiche E-Mail in anderer Schreibweise → derselbe Kunde, Name bleibt", async () => {
    const db = fakeDb();
    await saveInquiry(asDb(db), "c1", input({ name: "Anna", email: "Anna@Beispiel.de" }), "ok");
    await saveInquiry(asDb(db), "c1", input({ name: "Anderer Name", email: "anna@beispiel.de" }), "ok");
    expect(db.tables.customers).toHaveLength(1);
    expect(db.tables.customers[0].name).toBe("Anna");
    expect(db.tables.inquiries).toHaveLength(2);
  });

  it("gleiche E-Mail in zwei Firmen → zwei getrennte Kunden", async () => {
    // Review Focus 2
    const db = fakeDb();
    await saveInquiry(asDb(db), "c1", input(), "ok");
    await saveInquiry(asDb(db), "c2", input(), "ok");
    expect(db.tables.customers).toHaveLength(2);
    expect(new Set(db.tables.customers.map((c) => c.company_id))).toEqual(new Set(["c1", "c2"]));
  });

  it("manuell erfasst → source manual", async () => {
    const db = fakeDb();
    await saveInquiry(asDb(db), "c1", input(), "ok", "manual");
    expect(db.tables.inquiries[0].source).toBe("manual");
  });

  it("Speicherfehler → IntakeSaveError, keine E-Mail", async () => {
    const db = fakeDb({ failOn: "inquiries" });
    await expect(saveInquiry(asDb(db), "c1", input(), "ok")).rejects.toThrow(IntakeSaveError);
    expect(db.calls).not.toContain("insert:email_outbox");
  });

  it("Kundenfehler → IntakeSaveError", async () => {
    const db = fakeDb({ failOn: "customers" });
    await expect(saveInquiry(asDb(db), "c1", input(), "ok")).rejects.toThrow(IntakeSaveError);
  });

  it("scheitert nur das Ereignis, bleibt die Anfrage gespeichert und es gibt keinen Fehler", async () => {
    const db = fakeDb({ failOn: "inquiry_events" });
    const saved = await saveInquiry(asDb(db), "c1", input(), "ok");
    expect(db.tables.inquiries).toHaveLength(1);
    expect(saved.inquiryId).toBe(db.tables.inquiries[0].id);
  });

  it("Referenz-Kollision → neuer Versuch mit anderer Referenz", async () => {
    const first = "261201-AAAA";
    const db = fakeDb({
      tables: { customers: [], inquiries: [{ id: "alt", company_id: "c1", reference: first }] },
    });
    let n = 0;
    const rand = () => (n++ < 4 ? 0 : 0.5);
    const saved = await saveInquiry(asDb(db), "c1", input(), "ok", "form", {
      now: () => new Date("2026-12-01T10:00:00Z"),
      rand,
    });
    expect(saved.reference).not.toBe(first);
    expect(db.calls.filter((c) => c === "insert:inquiries")).toHaveLength(2);
  });
});

describe("afterSave", () => {
  const saved = (over = {}) => ({
    inquiryId: "inq-new",
    reference: "261201-K7QF",
    customerId: "cust-1",
    reviewState: "ok" as const,
    ...over,
  });

  it("reiht Bestätigung an den Kunden und Hinweis an die Firma ein", async () => {
    const db = fakeDb();
    await afterSave(asDb(db), COMPANY, saved(), input({ name: "<b>Anna</b>" }));
    const mails = db.tables.email_outbox;
    expect(mails).toHaveLength(2);
    const toCustomer = mails.find((m) => m.to_email === "Anna@Beispiel.de");
    const toCompany = mails.find((m) => m.to_email === "info@mueller.de");
    expect(toCustomer?.subject).toContain("261201-K7QF");
    expect(toCustomer?.reply_to).toBe("info@mueller.de");
    expect(toCompany?.html).toContain("/anfragen/inq-new");
    expect(toCompany?.html).not.toContain("<b>Anna</b>");
  });

  it("zur Prüfung markiert → nur Hinweis an die Firma, keine Bestätigung an die Absenderadresse", async () => {
    const db = fakeDb();
    await afterSave(asDb(db), COMPANY, saved({ reviewState: "needs_review" }), input());
    expect(db.tables.email_outbox).toHaveLength(1);
    expect(db.tables.email_outbox[0].to_email).toBe("info@mueller.de");
  });

  it("Mail-Fehler werfen nicht", async () => {
    const db = fakeDb({ failOn: "email_outbox" });
    await expect(afterSave(asDb(db), COMPANY, saved(), input())).resolves.toEqual({ confirmationQueued: false });
  });

  it("meldet, ob eine Bestätigung an den Kunden eingereiht wurde", async () => {
    const ok = fakeDb();
    expect(await afterSave(asDb(ok), COMPANY, saved(), input())).toEqual({ confirmationQueued: true });
    const flagged = fakeDb();
    expect(await afterSave(asDb(flagged), COMPANY, saved({ reviewState: "needs_review" }), input())).toEqual({
      confirmationQueued: false,
    });
  });

  it("Foto wird unter Firma/Anfrage gespeichert", async () => {
    const db = fakeDb();
    await afterSave(asDb(db), COMPANY, saved(), input({ photos: [JPEG_URL] }));
    expect(db.uploads).toHaveLength(1);
    expect(db.uploads[0].path.startsWith("c1/inq-new/")).toBe(true);
    expect(db.uploads[0].contentType).toBe("image/jpeg");
    expect(db.tables.inquiry_photos).toHaveLength(1);
  });

  it("Foto-Fehler wirft nicht und wird als Ereignis gespeichert", async () => {
    const db = fakeDb({ failStorage: true });
    const result = await afterSave(asDb(db), COMPANY, saved(), input({ photos: [JPEG_URL] }));
    expect(result.confirmationQueued).toBe(true);
    expect(db.tables.inquiry_photos ?? []).toHaveLength(0);
    expect(db.tables.inquiry_events.map((e) => e.type)).toContain("photo_failed");
  });

  it("gleicher Kunde mit offener Anfrage → beide bleiben sichtbar, duplicate_of gesetzt", async () => {
    const db = fakeDb({
      tables: {
        inquiries: [
          { id: "inq-alt", company_id: "c1", customer_id: "cust-1", status: "new", deleted_at: null, created_at: new Date().toISOString() },
          { id: "inq-new", company_id: "c1", customer_id: "cust-1", status: "new", deleted_at: null, created_at: new Date().toISOString() },
        ],
      },
    });
    await afterSave(asDb(db), COMPANY, saved(), input());
    expect(db.tables.inquiries).toHaveLength(2);
    expect(db.tables.inquiries.find((r) => r.id === "inq-new")?.duplicate_of).toBe("inq-alt");
    expect(db.tables.inquiry_events.map((e) => e.type)).toContain("duplicate_linked");
  });

  it("erledigte oder gelöschte Anfragen derselben Person zählen nicht als Doppelte", async () => {
    const db = fakeDb({
      tables: {
        inquiries: [
          { id: "inq-alt", company_id: "c1", customer_id: "cust-1", status: "done", deleted_at: null, created_at: new Date().toISOString() },
          { id: "inq-new", company_id: "c1", customer_id: "cust-1", status: "new", deleted_at: null, created_at: new Date().toISOString() },
        ],
      },
    });
    await afterSave(asDb(db), COMPANY, saved(), input());
    expect(db.tables.inquiries.find((r) => r.id === "inq-new")?.duplicate_of ?? null).toBeNull();
  });
});

describe("handleSubmit", () => {
  const deps = (db: ReturnType<typeof fakeDb>, over: Partial<SubmitDeps> = {}): SubmitDeps => ({
    db: asDb(db),
    getCompanyBySlug: async (slug) => (slug === "mueller" ? { ...COMPANY, status: "active" } : null),
    withinIpLimit: async () => true,
    ...over,
  });

  it("unbekannter Slug → not_found, nichts gespeichert", async () => {
    const db = fakeDb();
    const r = await handleSubmit(deps(db), "gibt-es-nicht", rawForm);
    expect(r).toMatchObject({ ok: false, code: "not_found" });
    expect(db.calls).toEqual([]);
  });

  it("gesperrte Firma → closed mit klarer Meldung, nichts gespeichert", async () => {
    // Review Focus 3
    const db = fakeDb();
    const r = await handleSubmit(
      deps(db, { getCompanyBySlug: async () => ({ ...COMPANY, status: "suspended" }) }),
      "mueller",
      rawForm,
    );
    expect(r).toMatchObject({ ok: false, code: "closed" });
    expect(r.ok === false && r.message.length).toBeGreaterThan(20);
    expect(db.calls).toEqual([]);
  });

  it("ungültige Eingabe → invalid mit Meldung, nichts gespeichert", async () => {
    const db = fakeDb();
    const r = await handleSubmit(deps(db), "mueller", { ...rawForm, email: "kein-mail" });
    expect(r).toMatchObject({ ok: false, code: "invalid" });
    expect(db.calls).toEqual([]);
  });

  it("Speichern scheitert → save_failed statt ok", async () => {
    const db = fakeDb({ failOn: "inquiries" });
    const r = await handleSubmit(deps(db), "mueller", rawForm);
    expect(r).toMatchObject({ ok: false, code: "save_failed" });
    expect(db.tables.email_outbox ?? []).toHaveLength(0);
  });

  it("Firmenabfrage scheitert → save_failed, kein Wurf", async () => {
    const db = fakeDb();
    const r = await handleSubmit(
      deps(db, { getCompanyBySlug: async () => { throw new Error("db down"); } }),
      "mueller",
      rawForm,
    );
    expect(r).toMatchObject({ ok: false, code: "save_failed" });
  });

  it("Erfolg → ok mit Referenz, Anfrage gespeichert, Mails eingereiht", async () => {
    const db = fakeDb();
    const r = await handleSubmit(deps(db), "mueller", rawForm);
    expect(r.ok).toBe(true);
    expect(db.tables.inquiries).toHaveLength(1);
    expect(r.ok && r.reference).toBe(db.tables.inquiries[0].reference);
    expect(db.tables.email_outbox).toHaveLength(2);
  });

  it("Lockfeld gefüllt → trotzdem gespeichert, als needs_review", async () => {
    const db = fakeDb();
    const r = await handleSubmit(deps(db), "mueller", { ...rawForm, honeypot: "http://spam.example" });
    expect(r.ok).toBe(true);
    expect(db.tables.inquiries[0].review_state).toBe("needs_review");
  });

  it("IP-Limit überschritten → trotzdem gespeichert, als needs_review", async () => {
    const db = fakeDb();
    const r = await handleSubmit(deps(db, { withinIpLimit: async () => false }), "mueller", rawForm);
    expect(r.ok).toBe(true);
    expect(db.tables.inquiries[0].review_state).toBe("needs_review");
  });

  it("stößt nach dem Speichern und Einreihen den E-Mail-Versand an", async () => {
    const db = fakeDb();
    let flushed = 0;
    let queuedWhenFlushed = -1;
    const r = await handleSubmit(
      deps(db, { flushOutbox: async () => { flushed++; queuedWhenFlushed = db.tables.email_outbox.length; } }),
      "mueller",
      rawForm,
    );
    expect(r.ok).toBe(true);
    expect(flushed).toBe(1);
    expect(queuedWhenFlushed).toBe(2);
  });

  it("kein Versand-Anstoß, wenn nichts gespeichert wurde", async () => {
    let flushed = 0;
    const flushOutbox = async () => { flushed++; };
    await handleSubmit(deps(fakeDb(), { flushOutbox }), "gibt-es-nicht", rawForm);
    await handleSubmit(deps(fakeDb(), { flushOutbox, getCompanyBySlug: async () => ({ ...COMPANY, status: "suspended" }) }), "mueller", rawForm);
    await handleSubmit(deps(fakeDb(), { flushOutbox }), "mueller", { ...rawForm, email: "x" });
    await handleSubmit(deps(fakeDb({ failOn: "inquiries" }), { flushOutbox }), "mueller", rawForm);
    expect(flushed).toBe(0);
  });

  it("Fehler beim Versand-Anstoß ändern nichts am Erfolg", async () => {
    const db = fakeDb();
    const r = await handleSubmit(
      deps(db, { flushOutbox: async () => { throw new Error("Resend down"); } }),
      "mueller",
      rawForm,
    );
    expect(r.ok).toBe(true);
    expect(db.tables.inquiries).toHaveLength(1);
  });

  it("confirmation: true bei normaler Anfrage, false bei zur Prüfung markierter", async () => {
    const normal = await handleSubmit(deps(fakeDb()), "mueller", rawForm);
    expect(normal.ok && normal.confirmation).toBe(true);
    const flagged = await handleSubmit(deps(fakeDb()), "mueller", { ...rawForm, honeypot: "http://spam.example" });
    expect(flagged.ok && flagged.confirmation).toBe(false);
  });

  it("confirmation: false, wenn die Bestätigung nicht eingereiht werden konnte", async () => {
    const r = await handleSubmit(deps(fakeDb({ failOn: "email_outbox" })), "mueller", rawForm);
    expect(r.ok && r.confirmation).toBe(false);
  });

  it("Fehler bei Fotos oder Mails ändern nichts am Erfolg", async () => {
    const db = fakeDb({ failOn: "email_outbox", failStorage: true });
    const r = await handleSubmit(deps(db), "mueller", { ...rawForm, photos: [JPEG_URL] });
    expect(r.ok).toBe(true);
    expect(db.tables.inquiries).toHaveLength(1);
  });
});
