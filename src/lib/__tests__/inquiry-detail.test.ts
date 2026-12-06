import { describe, expect, it } from "vitest";
import {
  describeEvent,
  filterOwnPhotoPaths,
  replyToHtml,
  validateNote,
  validateReply,
} from "@/lib/inquiry-detail";
import type { DbClient } from "@/lib/server/db";
import { handleManualInquiry } from "@/lib/server/manual.server";
import { handleReply, type ReplyDeps } from "@/lib/server/reply.server";
import { fakeDb } from "./helpers/fake-db";

const asDb = (d: ReturnType<typeof fakeDb>) => d as unknown as DbClient;
const INQUIRY_ID = "40000000-0000-0000-0000-00000000000a";
const COMPANY = { id: "c1", name: "Gärtnerei Müller", contactEmail: "info@mueller.de" };
const NOW = new Date("2026-12-01T10:00:00.000Z");
const reply = { inquiryId: INQUIRY_ID, subject: "Ihre Anfrage", body: "Gerne!\nWann passt es Ihnen?" };

const deps = (db: ReturnType<typeof fakeDb>, over: Partial<ReplyDeps> = {}): ReplyDeps => ({
  db: asDb(db),
  company: COMPANY,
  now: NOW,
  getContact: async (id) => (id === INQUIRY_ID ? { email: "kunde@example.de", firstResponseAt: null } : null),
  ...over,
});

describe("replyToHtml", () => {
  it("escaped HTML und setzt <br>", () => {
    const html = replyToHtml("<b>Hi</b>\nZeile 2");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;");
    expect(html).toContain("<br>");
  });
});

describe("validateReply / validateNote", () => {
  it("gültige Antwort", () => {
    expect(validateReply(reply).ok).toBe(true);
  });
  it("lehnt leeren Betreff, leeren Text und kaputte ID ab", () => {
    expect(validateReply({ ...reply, subject: "  " }).ok).toBe(false);
    expect(validateReply({ ...reply, body: "" }).ok).toBe(false);
    expect(validateReply({ ...reply, inquiryId: "x" }).ok).toBe(false);
    expect(validateReply({ ...reply, body: "x".repeat(10001) }).ok).toBe(false);
  });
  it("Notiz", () => {
    expect(validateNote({ inquiryId: INQUIRY_ID, text: " Rückruf vereinbart " })).toEqual({
      ok: true,
      value: { inquiryId: INQUIRY_ID, text: "Rückruf vereinbart" },
    });
    expect(validateNote({ inquiryId: INQUIRY_ID, text: "" }).ok).toBe(false);
    expect(validateNote(null).ok).toBe(false);
  });
});

describe("handleReply", () => {
  it("reiht die E-Mail mit Reply-To der Firma ein, schreibt das Ereignis und setzt first_response_at", async () => {
    const db = fakeDb({ tables: { inquiries: [{ id: INQUIRY_ID, company_id: "c1", first_response_at: null }] } });
    const result = await handleReply(deps(db), reply);
    expect(result.outboxId).toBe(db.tables.email_outbox[0].id);
    expect(db.tables.email_outbox).toHaveLength(1);
    expect(db.tables.email_outbox[0]).toMatchObject({
      company_id: "c1",
      inquiry_id: INQUIRY_ID,
      to_email: "kunde@example.de",
      subject: "Ihre Anfrage",
      reply_to: "info@mueller.de",
    });
    expect(db.tables.inquiry_events.map((e) => e.type)).toEqual(["email_sent"]);
    expect(db.tables.inquiries[0].first_response_at).toBe(NOW.toISOString());
  });

  it("bestehendes first_response_at bleibt", async () => {
    const db = fakeDb({ tables: { inquiries: [{ id: INQUIRY_ID, company_id: "c1", first_response_at: "2026-11-30T08:00:00.000Z" }] } });
    await handleReply(deps(db, { getContact: async () => ({ email: "kunde@example.de", firstResponseAt: "2026-11-30T08:00:00.000Z" }) }), reply);
    expect(db.tables.inquiries[0].first_response_at).toBe("2026-11-30T08:00:00.000Z");
  });

  it("fremde Anfrage-ID (getContact null) → Fehler, nichts eingereiht", async () => {
    const db = fakeDb();
    await expect(handleReply(deps(db), { ...reply, inquiryId: "40000000-0000-0000-0000-0000000000ff" })).rejects.toThrow("Anfrage nicht gefunden");
    expect(db.calls).not.toContain("insert:email_outbox");
  });

  it("Einreihen scheitert → Fehler sichtbar, kein Ereignis email_sent, first_response_at unverändert", async () => {
    const db = fakeDb({
      failOn: "email_outbox",
      tables: { inquiries: [{ id: INQUIRY_ID, company_id: "c1", first_response_at: null }] },
    });
    await expect(handleReply(deps(db), reply)).rejects.toThrow();
    expect(db.tables.inquiry_events ?? []).toHaveLength(0);
    expect(db.tables.inquiries[0].first_response_at).toBeNull();
  });
});

describe("handleManualInquiry", () => {
  it("speichert mit source manual und review_state ok", async () => {
    const db = fakeDb();
    const r = await handleManualInquiry(asDb(db), "c1", {
      name: "Telefonkunde",
      email: "tel@example.de",
      description: "Anruf: Rasen mähen",
      honeypot: "ignoriert",
    });
    expect(r.ok).toBe(true);
    expect(db.tables.inquiries[0]).toMatchObject({ source: "manual", review_state: "ok", company_id: "c1" });
    expect(db.tables.email_outbox ?? []).toHaveLength(0);
  });
  it("ungültige Eingabe → Meldung, nichts gespeichert", async () => {
    const db = fakeDb();
    const r = await handleManualInquiry(asDb(db), "c1", { name: "", email: "x", description: "" });
    expect(r.ok).toBe(false);
    expect(db.calls).toEqual([]);
  });
  it("Speicherfehler → ok false mit Meldung", async () => {
    const db = fakeDb({ failOn: "inquiries" });
    const r = await handleManualInquiry(asDb(db), "c1", { name: "A", email: "a@b.de", description: "x" });
    expect(r.ok).toBe(false);
  });
});

describe("filterOwnPhotoPaths", () => {
  it("lässt nur Pfade der eigenen Firma durch", () => {
    expect(
      filterOwnPhotoPaths(["c1/i1/a.jpg", "c2/i9/b.jpg", "../x", "c1/i1/c.jpg"], "c1"),
    ).toEqual(["c1/i1/a.jpg", "c1/i1/c.jpg"]);
  });
});

describe("describeEvent", () => {
  it("beschreibt Ereignisse auf Deutsch", () => {
    expect(describeEvent("created", { source: "form", review_state: "ok" })).toBe("Anfrage über das Formular eingegangen");
    expect(describeEvent("created", { source: "manual" })).toBe("Anfrage von Hand erfasst");
    expect(describeEvent("created", { source: "form", review_state: "needs_review" })).toContain("zur Prüfung");
    expect(describeEvent("status_changed", { from: "new", to: "in_progress" })).toBe("Status geändert: Neu → In Bearbeitung");
    expect(describeEvent("note", { text: "Rückruf" })).toBe("Notiz: Rückruf");
    expect(describeEvent("email_failed", {})).toContain("nicht zugestellt");
    expect(describeEvent("review_accepted", {})).toBe("Als echte Anfrage übernommen");
    expect(describeEvent("customer_reply", { text: "Passt mir gut" })).toBe("Antwort des Kunden: Passt mir gut");
    expect(describeEvent("unbekannt", {})).toBe("unbekannt");
  });
});
