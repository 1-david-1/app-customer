import { describe, expect, it, vi } from "vitest";
import { MAX_CUSTOMER_IMAGES } from "../customers";
import { companyFromImagePath, customerImagePath, signedImageUrls, storeCustomerImage } from "@/lib/server/customer-images.server";
import { handleCustomerMessage, type MessageDeps } from "@/lib/server/messages.server";
import type { DbClient } from "@/lib/server/db";
import { fakeDb } from "./helpers/fake-db";

const asDb = (d: unknown) => d as DbClient;
const COMPANY = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";
const CUSTOMER = "22222222-2222-4222-8222-222222222222";

// Kleinstes gültiges „JPEG“ für die Prüfung der Kennung (FF D8 FF …)
const jpegBytes = (n = 10) => Uint8Array.from([0xff, 0xd8, 0xff, ...new Array(n).fill(1)]);
const toDataUrl = (bytes: Uint8Array) => `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`;

describe("Nachricht an Kunden", () => {
  function deps(over: Partial<MessageDeps> = {}, db = fakeDb()) {
    const base: MessageDeps = {
      db: asDb(db),
      company: { id: COMPANY, name: "Gärtnerei Müller", contactEmail: "chef@mueller.de" },
      now: new Date("2026-12-12T10:00:00Z"),
      actorId: "user-1",
      isMessagingEnabled: async () => true,
      getCustomer: async () => ({ email: "kunde@example.de" }),
    };
    return { db, d: { ...base, ...over } };
  }
  const input = { customerId: CUSTOMER, subject: "Terminvorschlag", body: "Hallo,\nwir kommen am Montag." };

  it("ausgeschaltete Funktion: nichts wird eingereiht", async () => {
    const { db, d } = deps({ isMessagingEnabled: async () => false });
    await expect(handleCustomerMessage(d, input)).rejects.toThrow("ausgeschaltet");
    expect(db.tables.email_outbox ?? []).toHaveLength(0);
    expect(db.tables.customer_messages ?? []).toHaveLength(0);
  });

  it("Kunde gehört nicht zur Firma: Fehler, nichts eingereiht", async () => {
    const { db, d } = deps({ getCustomer: async () => null });
    await expect(handleCustomerMessage(d, input)).rejects.toThrow("nicht gefunden");
    expect(db.tables.email_outbox ?? []).toHaveLength(0);
  });

  it("Erfolg: Mail an den Kunden, Antworten an die Firma, Verlauf am Kunden", async () => {
    const { db, d } = deps();
    const { outboxId } = await handleCustomerMessage(d, input);
    expect(db.tables.email_outbox[0]).toMatchObject({
      id: outboxId,
      company_id: COMPANY,
      to_email: "kunde@example.de",
      subject: "Terminvorschlag",
      reply_to: "chef@mueller.de",
    });
    expect(db.tables.customer_messages[0]).toMatchObject({
      company_id: COMPANY,
      customer_id: CUSTOMER,
      subject: "Terminvorschlag",
      body: input.body,
      outbox_id: outboxId,
      sent_by: "user-1",
    });
  });

  it("HTML im Text wird nicht ausgeführt", async () => {
    const { db, d } = deps();
    await handleCustomerMessage(d, { ...input, body: '<script>alert(1)</script> & "Hallo"' });
    const html = String(db.tables.email_outbox[0].html);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("Fehler beim Verlaufseintrag verhindert den Versand nicht", async () => {
    const db = fakeDb({ failOn: "customer_messages" });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { d } = deps({}, db);
    await expect(handleCustomerMessage(d, input)).resolves.toHaveProperty("outboxId");
    expect(db.tables.email_outbox).toHaveLength(1);
    spy.mockRestore();
  });

  it("Einreihen scheitert: Fehler, kein Verlaufseintrag (es entsteht nie der Eindruck einer gesendeten Mail)", async () => {
    const db = fakeDb({ failOn: "email_outbox" });
    const { d } = deps({}, db);
    await expect(handleCustomerMessage(d, input)).rejects.toThrow();
    expect(db.tables.customer_messages ?? []).toHaveLength(0);
  });
});

describe("Pfade der Kundenbilder", () => {
  it("baut Pfade aus Firma, Kunde und Datei", () => {
    expect(customerImagePath(COMPANY, CUSTOMER, "abc-123")).toBe(`${COMPANY}/${CUSTOMER}/abc-123.jpg`);
  });
  it("lehnt Pfadteile mit Schrägstrich, Punkten oder Leerzeichen ab (kein Ausbrechen aus dem Ordner)", () => {
    for (const bad of ["../x", "a/b", "a b", "", "a.b"]) {
      expect(() => customerImagePath(COMPANY, CUSTOMER, bad)).toThrow();
      expect(() => customerImagePath(bad, CUSTOMER, "f")).toThrow();
    }
  });
  it("liest die Firma nur aus gültigen Pfaden", () => {
    expect(companyFromImagePath(`${COMPANY}/${CUSTOMER}/f.jpg`)).toBe(COMPANY);
    for (const bad of ["", "a/b", `${COMPANY}/${CUSTOMER}/f.png`, `${COMPANY}/${CUSTOMER}/../f.jpg`, `${COMPANY}/${CUSTOMER}/x/f.jpg`]) {
      expect(companyFromImagePath(bad)).toBeNull();
    }
  });
});

describe("storeCustomerImage", () => {
  /** Eigene kleine Attrappe: Zähler, Speicher und Einfügen lassen sich einzeln steuern. */
  function setup(opts: { images?: number; failStorage?: boolean; failInsert?: boolean } = {}) {
    const uploads: string[] = [];
    const removed: string[][] = [];
    const rows: Record<string, unknown>[] = [];
    const admin = {
      from: (table: string) => {
        if (table !== "customer_images") throw new Error(`unerwartete Tabelle ${table}`);
        const chain = {
          select: (_cols: string, o?: { count?: string; head?: boolean }) =>
            o?.head
              ? { eq: () => ({ eq: async () => ({ count: opts.images ?? 0, error: null }) }) }
              : { single: async () => ({ data: rows.at(-1) ?? null, error: null }) },
          insert: (row: Record<string, unknown>) => {
            if (opts.failInsert) return { select: () => ({ single: async () => ({ data: null, error: { message: "kaputt" } }) }) };
            rows.push({ id: "img-1", ...row });
            return { select: () => ({ single: async () => ({ data: { id: "img-1" }, error: null }) }) };
          },
        };
        return chain;
      },
      storage: {
        from: () => ({
          upload: async (path: string) => {
            if (opts.failStorage) return { data: null, error: { message: "Speicher kaputt" } };
            uploads.push(path);
            return { data: { path }, error: null };
          },
          remove: async (paths: string[]) => {
            removed.push(paths);
            return { error: null };
          },
        }),
      },
    };
    return { admin: asDb(admin), uploads, removed, rows };
  }
  const target = (admin: DbClient) => ({ admin, companyId: COMPANY, customerId: CUSTOMER });

  it("speichert ein gültiges JPEG im Firmenordner und trägt es ein", async () => {
    const { admin, uploads, rows } = setup();
    const r = await storeCustomerImage(target(admin), toDataUrl(jpegBytes()), "So soll die Hecke aussehen");
    expect(uploads[0].startsWith(`${COMPANY}/${CUSTOMER}/`)).toBe(true);
    expect(uploads[0].endsWith(".jpg")).toBe(true);
    expect(rows[0]).toMatchObject({ company_id: COMPANY, customer_id: CUSTOMER, caption: "So soll die Hecke aussehen", storage_path: uploads[0] });
    expect(r.id).toBe("img-1");
  });

  it("lehnt Dateien ab, die kein JPEG sind (z. B. PNG oder Skript als Bild getarnt)", async () => {
    const { admin, uploads } = setup();
    const png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64")}`;
    const fake = `data:image/jpeg;base64,${Buffer.from("<script>alert(1)</script>").toString("base64")}`;
    for (const url of [png, fake, "data:image/jpeg;base64,%%%", "kein-bild"]) {
      await expect(storeCustomerImage(target(admin), url, null)).rejects.toThrow("JPEG");
    }
    expect(uploads).toHaveLength(0);
  });

  it("lehnt Bilder über 5 MB ab", async () => {
    const { admin, uploads } = setup();
    await expect(storeCustomerImage(target(admin), toDataUrl(jpegBytes(5 * 1024 * 1024)), null)).rejects.toThrow("zu groß");
    expect(uploads).toHaveLength(0);
  });

  it("begrenzt die Zahl der Bilder je Kunde", async () => {
    const { admin, uploads } = setup({ images: MAX_CUSTOMER_IMAGES });
    await expect(storeCustomerImage(target(admin), toDataUrl(jpegBytes()), null)).rejects.toThrow("höchstens");
    expect(uploads).toHaveLength(0);
  });

  it("Speicherfehler: Fehler, keine Zeile", async () => {
    const { admin, rows } = setup({ failStorage: true });
    await expect(storeCustomerImage(target(admin), toDataUrl(jpegBytes()), null)).rejects.toThrow("nicht gespeichert");
    expect(rows).toHaveLength(0);
  });

  it("Eintrag scheitert: die hochgeladene Datei wird wieder entfernt (keine Waisen)", async () => {
    const { admin, uploads, removed } = setup({ failInsert: true });
    await expect(storeCustomerImage(target(admin), toDataUrl(jpegBytes()), null)).rejects.toThrow("nicht gespeichert");
    expect(removed).toEqual([[uploads[0]]]);
  });
});

describe("signedImageUrls", () => {
  it("erstellt Links nur für Bilder der eigenen Firma", async () => {
    const asked: string[][] = [];
    const db = {
      storage: {
        from: () => ({
          createSignedUrls: async (paths: string[]) => {
            asked.push(paths);
            return { data: paths.map((path) => ({ path, signedUrl: `https://x/${path}`, error: null })), error: null };
          },
        }),
      },
    };
    const own = `${COMPANY}/${CUSTOMER}/a.jpg`;
    const foreign = `${OTHER}/${CUSTOMER}/b.jpg`;
    const rows = [own, foreign, "kaputt"].map((storage_path, i) => ({ id: String(i), storage_path, caption: null, created_at: "2026-12-12T00:00:00Z" }));
    const out = await signedImageUrls(asDb(db), rows, COMPANY);
    expect(asked).toEqual([[own]]);
    expect(out.map((o) => o.url)).toEqual([`https://x/${own}`]);
  });
  it("Fehler beim Erstellen der Links: leere Liste statt Absturz", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = { storage: { from: () => ({ createSignedUrls: async () => ({ data: null, error: { message: "kaputt" } }) }) } };
    const rows = [{ id: "1", storage_path: `${COMPANY}/${CUSTOMER}/a.jpg`, caption: null, created_at: "x" }];
    expect(await signedImageUrls(asDb(db), rows, COMPANY)).toEqual([]);
    spy.mockRestore();
  });
});
