import { describe, expect, it } from "vitest";
import type { DbClient } from "@/lib/server/db";
import {
  MAX_ATTEMPTS,
  deliveryStatus,
  enqueueEmail,
  flushOutboxSafely,
  nextAttemptAt,
  processOutbox,
  type SendFn,
} from "@/lib/server/outbox.server";
import { fakeDb } from "./helpers/fake-db";

const t = new Date("2026-12-01T10:00:00.000Z");
const asDb = (d: ReturnType<typeof fakeDb>) => d as unknown as DbClient;
const ok: SendFn = async () => ({ ok: true });
const pending = (over: Record<string, unknown> = {}) => ({
  id: "o1",
  company_id: "c1",
  inquiry_id: "i1",
  to_email: "kunde@example.de",
  subject: "Hallo",
  html: "<p>Hi</p>",
  reply_to: null,
  status: "pending",
  attempts: 0,
  last_error: null,
  next_attempt_at: "2026-12-01T09:00:00.000Z",
  ...over,
});

describe("nextAttemptAt", () => {
  it("Wartezeiten", () => {
    expect(nextAttemptAt(1, t).getTime() - t.getTime()).toBe(60_000);
    expect(nextAttemptAt(2, t).getTime() - t.getTime()).toBe(5 * 60_000);
    expect(nextAttemptAt(3, t).getTime() - t.getTime()).toBe(15 * 60_000);
    expect(nextAttemptAt(4, t).getTime() - t.getTime()).toBe(60 * 60_000);
    expect(nextAttemptAt(5, t).getTime() - t.getTime()).toBe(240 * 60_000);
    expect(MAX_ATTEMPTS).toBe(5);
  });
});

describe("enqueueEmail", () => {
  it("legt eine pending-Zeile an und liefert die ID", async () => {
    const db = fakeDb();
    const id = await enqueueEmail(asDb(db), {
      companyId: "c1",
      inquiryId: "i1",
      to: "kunde@example.de",
      subject: "Hallo",
      html: "<p>Hi</p>",
      replyTo: "firma@example.de",
    }, t);
    expect(db.tables.email_outbox).toHaveLength(1);
    expect(db.tables.email_outbox[0]).toMatchObject({
      id,
      company_id: "c1",
      inquiry_id: "i1",
      to_email: "kunde@example.de",
      reply_to: "firma@example.de",
      status: "pending",
      attempts: 0,
      next_attempt_at: t.toISOString(),
    });
  });
  it("Datenbankfehler werden geworfen (kein stilles Verschwinden)", async () => {
    const db = fakeDb({ failOn: "email_outbox" });
    await expect(
      enqueueEmail(asDb(db), { companyId: "c1", to: "a@b.de", subject: "x", html: "y" }),
    ).rejects.toThrow();
  });
});

describe("processOutbox", () => {
  it("Erfolg → sent, sent_at gesetzt", async () => {
    const db = fakeDb({ tables: { email_outbox: [pending()] } });
    const r = await processOutbox(asDb(db), ok, t);
    expect(r).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect(db.tables.email_outbox[0]).toMatchObject({ status: "sent", sent_at: t.toISOString(), attempts: 1 });
  });

  it("Fehler → pending, attempts +1, last_error gesetzt, next_attempt_at in der Zukunft", async () => {
    const db = fakeDb({ tables: { email_outbox: [pending()] } });
    const r = await processOutbox(asDb(db), async () => ({ ok: false, error: "Resend 500" }), t);
    expect(r).toEqual({ sent: 0, retried: 1, failed: 0 });
    const row = db.tables.email_outbox[0];
    expect(row).toMatchObject({ status: "pending", attempts: 1, last_error: "Resend 500" });
    expect(row.next_attempt_at).toBe(nextAttemptAt(1, t).toISOString());
  });

  it("Zeile mit next_attempt_at in der Zukunft bleibt unberührt", async () => {
    const db = fakeDb({ tables: { email_outbox: [pending({ next_attempt_at: "2026-12-01T11:00:00.000Z" })] } });
    let calls = 0;
    const r = await processOutbox(asDb(db), async () => { calls++; return { ok: true }; }, t);
    expect(calls).toBe(0);
    expect(r).toEqual({ sent: 0, retried: 0, failed: 0 });
    expect(db.tables.email_outbox[0].status).toBe("pending");
  });

  it("nach 5 Fehlversuchen → failed und Event email_failed mit inquiry_id", async () => {
    const db = fakeDb({ tables: { email_outbox: [pending({ attempts: 4 })] } });
    const r = await processOutbox(asDb(db), async () => ({ ok: false, error: "Postfach voll" }), t);
    expect(r).toEqual({ sent: 0, retried: 0, failed: 1 });
    expect(db.tables.email_outbox[0]).toMatchObject({ status: "failed", attempts: 5 });
    expect(db.tables.inquiry_events).toHaveLength(1);
    expect(db.tables.inquiry_events[0]).toMatchObject({
      company_id: "c1",
      inquiry_id: "i1",
      type: "email_failed",
    });
  });

  it("send wirft → processOutbox wirft nicht, Zeile bleibt pending", async () => {
    // Review Focus 1
    const db = fakeDb({ tables: { email_outbox: [pending()] } });
    const send: SendFn = async () => {
      throw new Error("boom");
    };
    const r = await processOutbox(asDb(db), send, t);
    expect(r.retried).toBe(1);
    expect(db.tables.email_outbox[0]).toMatchObject({ status: "pending", attempts: 1 });
  });

  it("send liefert not_configured → bleibt pending, kein Wurf", async () => {
    // Review Focus 1
    const db = fakeDb({ tables: { email_outbox: [pending()] } });
    const r = await processOutbox(asDb(db), async () => ({ ok: false, error: "not_configured" }), t);
    expect(r.retried).toBe(1);
    expect(db.tables.email_outbox[0].status).toBe("pending");
  });

  it("zwei gleichzeitige Läufe versenden dieselbe Mail nur einmal", async () => {
    const db = fakeDb({ tables: { email_outbox: [pending()] } });
    let calls = 0;
    const send: SendFn = async () => { calls++; return { ok: true }; };
    await Promise.all([processOutbox(asDb(db), send, t), processOutbox(asDb(db), send, t)]);
    expect(calls).toBe(1);
  });
});

describe("flushOutboxSafely", () => {
  it("versendet fällige Mails sofort", async () => {
    const db = fakeDb({ tables: { email_outbox: [pending()] } });
    let sent = 0;
    await flushOutboxSafely(asDb(db), async () => { sent++; return { ok: true }; }, t);
    expect(sent).toBe(1);
    expect(db.tables.email_outbox[0].status).toBe("sent");
  });
  it("wirft nie, auch wenn die Warteschlange nicht lesbar ist", async () => {
    const db = fakeDb({ failOn: "email_outbox" });
    await expect(flushOutboxSafely(asDb(db), ok, t)).resolves.toBe(undefined);
  });
  it("wirft nie, wenn das Senden wirft", async () => {
    const db = fakeDb({ tables: { email_outbox: [pending()] } });
    await expect(
      flushOutboxSafely(asDb(db), async () => { throw new Error("boom"); }, t),
    ).resolves.toBe(undefined);
    expect(db.tables.email_outbox[0].status).toBe("pending");
  });
  it("wartet nicht länger als das Zeitlimit, die Mail bleibt für den nächsten Lauf", async () => {
    const db = fakeDb({ tables: { email_outbox: [pending()] } });
    const hanging: SendFn = () => new Promise(() => {});
    const start = Date.now();
    await flushOutboxSafely(asDb(db), hanging, t, 50);
    expect(Date.now() - start).toBeLessThan(1000);
    expect(db.tables.email_outbox[0].status).toBe("pending");
  });
});

describe("deliveryStatus", () => {
  const row = (status: string, company = "c1") => pending({ id: "o9", status, company_id: company });
  it("gesendet, fehlgeschlagen, eingereiht", async () => {
    expect(await deliveryStatus(asDb(fakeDb({ tables: { email_outbox: [row("sent")] } })), "c1", "o9")).toBe("sent");
    expect(await deliveryStatus(asDb(fakeDb({ tables: { email_outbox: [row("failed")] } })), "c1", "o9")).toBe("failed");
    expect(await deliveryStatus(asDb(fakeDb({ tables: { email_outbox: [row("pending")] } })), "c1", "o9")).toBe("queued");
  });
  it("unbekannte oder fremde Mail zählt als eingereiht", async () => {
    expect(await deliveryStatus(asDb(fakeDb()), "c1", "o9")).toBe("queued");
    expect(await deliveryStatus(asDb(fakeDb({ tables: { email_outbox: [row("sent", "c2")] } })), "c1", "o9")).toBe("queued");
  });
});
