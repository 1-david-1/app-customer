import { describe, expect, it } from "vitest";
import {
  agingBuckets,
  categoryBreakdown,
  dueDateOf,
  monthlySeries,
  parseEuroToCents,
  paymentStatus,
  summarize,
  validatePayment,
  type Payment,
} from "../finance";

const TODAY = "2026-12-12";
let n = 0;
const pay = (over: Partial<Payment>): Payment => ({
  id: `p${++n}`,
  direction: "income",
  amount_cents: 10000,
  occurred_on: "2026-12-01",
  due_on: null,
  paid_on: null,
  category: null,
  counterparty: null,
  description: null,
  customer_id: null,
  inquiry_id: null,
  ...over,
});

describe("parseEuroToCents", () => {
  it("versteht deutsche und englische Schreibweisen", () => {
    expect(parseEuroToCents("120,50")).toBe(12050);
    expect(parseEuroToCents("1.234,56")).toBe(123456);
    expect(parseEuroToCents("1234.56")).toBe(123456);
    expect(parseEuroToCents("1.234")).toBe(123400);
    expect(parseEuroToCents("12,5")).toBe(1250);
    expect(parseEuroToCents("12 €")).toBe(1200);
    expect(parseEuroToCents("1.234.567,89")).toBe(123456789);
    expect(parseEuroToCents(19.99)).toBe(1999);
  });
  it("lehnt ungültige, negative und leere Beträge ab", () => {
    for (const bad of ["", "0", "0,00", "-5", "abc", "1,234,5", "12,345", "1e5", null, undefined, NaN, 0, -1]) {
      expect(parseEuroToCents(bad)).toBeNull();
    }
  });
  it("rechnet ohne Gleitkomma-Fehler (0,1 + 0,2)", () => {
    expect(parseEuroToCents("0,29")).toBe(29);
    expect(parseEuroToCents("1.005,10")).toBe(100510);
  });
});

describe("validatePayment", () => {
  it("Schnellerfassung: Richtung, Betrag, bezahlt heute", () => {
    const r = validatePayment({ direction: "expense", amount: "45,90", paid: true }, TODAY);
    expect(r).toEqual({
      ok: true,
      value: {
        direction: "expense",
        amountCents: 4590,
        occurredOn: TODAY,
        dueOn: null,
        paidOn: TODAY,
        category: null,
        counterparty: null,
        description: null,
        customerId: null,
        inquiryId: null,
      },
    });
  });
  it("offene Rechnung mit Fälligkeit hat kein Zahlungsdatum", () => {
    const r = validatePayment({ direction: "income", amount: "500", paid: false, dueOn: "2026-12-30", occurredOn: "2026-12-10" }, TODAY);
    expect(r.ok && r.value.paidOn).toBeNull();
    expect(r.ok && r.value.dueOn).toBe("2026-12-30");
  });
  it("lehnt ungültige Eingaben mit verständlicher Meldung ab", () => {
    expect(validatePayment({ direction: "x", amount: "5" }, TODAY)).toMatchObject({ ok: false });
    expect(validatePayment({ direction: "income", amount: "0" }, TODAY)).toMatchObject({ ok: false, message: expect.stringContaining("Betrag") });
    expect(validatePayment({ direction: "income", amount: "5", occurredOn: "2026-02-30" }, TODAY)).toMatchObject({ ok: false });
    expect(validatePayment({ direction: "income", amount: "5", customerId: "nope" }, TODAY)).toMatchObject({ ok: false });
    expect(validatePayment({ direction: "income", amount: "5", description: "x".repeat(501) }, TODAY)).toMatchObject({ ok: false });
  });
});

describe("Status", () => {
  it("bezahlt, offen, überfällig", () => {
    expect(paymentStatus(pay({ paid_on: TODAY }), TODAY)).toBe("paid");
    expect(paymentStatus(pay({ due_on: "2026-12-20" }), TODAY)).toBe("open");
    expect(paymentStatus(pay({ due_on: "2026-12-11" }), TODAY)).toBe("overdue");
    expect(paymentStatus(pay({ due_on: TODAY }), TODAY)).toBe("open");
  });
  it("Rechnung an Kunden ohne Fälligkeit: 14 Tage nach der Rechnung; Ausgabe ohne Fälligkeit nie überfällig", () => {
    expect(dueDateOf(pay({ occurred_on: "2026-11-20" }))).toBe("2026-12-04");
    expect(paymentStatus(pay({ occurred_on: "2026-11-20" }), TODAY)).toBe("overdue");
    expect(paymentStatus(pay({ direction: "expense", occurred_on: "2026-01-01" }), TODAY)).toBe("open");
  });
});

describe("summarize", () => {
  const list = [
    pay({ paid_on: TODAY, amount_cents: 20000 }),
    pay({ paid_on: TODAY, direction: "expense", amount_cents: 5000 }),
    pay({ paid_on: "2026-12-03", amount_cents: 30000 }),
    pay({ paid_on: "2026-11-30", amount_cents: 99999 }), // anderer Monat
    pay({ due_on: "2026-12-01", amount_cents: 7000 }), // offen, überfällig
    pay({ due_on: "2027-01-01", amount_cents: 3000 }), // offen
    pay({ direction: "expense", due_on: "2026-12-05", amount_cents: 1200 }), // offene Ausgabe, überfällig
  ];
  it("Tag, Monat, Saldo", () => {
    const s = summarize(list, TODAY);
    expect(s.today).toEqual({ income: 20000, expense: 5000, balance: 15000 });
    expect(s.month).toEqual({ income: 50000, expense: 5000, balance: 45000 });
  });
  it("offene und überfällige Posten", () => {
    const s = summarize(list, TODAY);
    expect(s.receivablesOpen).toBe(10000);
    expect(s.overdueReceivables).toBe(7000);
    expect(s.payablesOpen).toBe(1200);
    expect(s.overduePayables).toBe(1200);
    expect(s.overdueCount).toBe(2);
  });
  it("leere Liste ergibt Nullen", () => {
    expect(summarize([], TODAY).month.balance).toBe(0);
  });
});

describe("monthlySeries", () => {
  it("liefert die letzten Monate, älteste zuerst, mit laufendem Saldo inkl. früherer Zahlungen", () => {
    const list = [
      pay({ paid_on: "2026-12-02", amount_cents: 1000 }),
      pay({ paid_on: "2026-11-15", direction: "expense", amount_cents: 400 }),
      pay({ paid_on: "2026-09-01", amount_cents: 5000 }), // vor dem Zeitraum
      pay({ amount_cents: 777 }), // offen, zählt nicht
    ];
    const s = monthlySeries(list, TODAY, 3);
    expect(s.map((m) => m.month)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(s.map((m) => m.balance)).toEqual([0, -400, 1000]);
    expect(s.map((m) => m.cumulative)).toEqual([5000, 4600, 5600]);
  });
});

describe("categoryBreakdown", () => {
  it("summiert je Kategorie im Zeitraum, größte zuerst, leer = Ohne Kategorie", () => {
    const list = [
      pay({ direction: "expense", paid_on: "2026-12-02", amount_cents: 300, category: "Material" }),
      pay({ direction: "expense", paid_on: "2026-12-03", amount_cents: 200, category: "Material" }),
      pay({ direction: "expense", paid_on: "2026-12-04", amount_cents: 900 }),
      pay({ direction: "expense", paid_on: "2026-10-04", amount_cents: 5000, category: "Löhne" }),
      pay({ direction: "income", paid_on: "2026-12-04", amount_cents: 1, category: "Auftrag" }),
    ];
    expect(categoryBreakdown(list, "expense", "2026-12-01", "2026-12-31")).toEqual([
      { category: "Ohne Kategorie", total: 900 },
      { category: "Material", total: 500 },
    ]);
  });
});

describe("agingBuckets", () => {
  it("ordnet offene Forderungen nach Überfälligkeit", () => {
    const list = [
      pay({ due_on: "2026-12-20", amount_cents: 100 }),
      pay({ due_on: "2026-12-12", amount_cents: 200 }),
      pay({ due_on: "2026-11-20", amount_cents: 400 }), // 22 Tage
      pay({ due_on: "2026-10-20", amount_cents: 800 }), // 53 Tage
      pay({ due_on: "2026-08-01", amount_cents: 1600 }), // >60
      pay({ direction: "expense", due_on: "2026-08-01", amount_cents: 99999 }),
      pay({ paid_on: TODAY, due_on: "2026-08-01", amount_cents: 99999 }),
    ];
    const b = agingBuckets(list, TODAY);
    expect(b.map((x) => x.total)).toEqual([300, 400, 800, 1600]);
    expect(b.map((x) => x.count)).toEqual([2, 1, 1, 1]);
  });
});
