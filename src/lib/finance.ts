/** Reine Logik für Zahlungen und Finanzübersicht. Beträge in Cent (EUR), Tage als „YYYY-MM-DD“ (Berliner Kalendertag). */
import { addDaysKey, addMonths, diffDays, isDateKey, monthOfKey } from "@/lib/date-keys";
import { cleanText, fail, isUuid, type Validation } from "@/lib/validation";

export type Direction = "income" | "expense";

export type Payment = {
  id: string;
  direction: Direction;
  amount_cents: number;
  occurred_on: string;
  due_on: string | null;
  paid_on: string | null;
  category: string | null;
  counterparty: string | null;
  description: string | null;
  customer_id: string | null;
  inquiry_id: string | null;
};

export const INCOME_CATEGORIES = ["Auftrag", "Wartung", "Material (weiterberechnet)", "Sonstiges"] as const;
export const EXPENSE_CATEGORIES = ["Material", "Löhne", "Fahrzeug und Kraftstoff", "Maschinen und Geräte", "Versicherung", "Miete", "Sonstiges"] as const;
export const NO_CATEGORY = "Ohne Kategorie";

const MAX_CENTS = 100_000_000_000;

/**
 * Wandelt eine Eingabe wie „1.234,56“, „1234.56“ oder „12,5“ in Cent. null bei ungültigem oder nicht positivem Betrag.
 * Mit Komma gilt der Punkt als Tausendertrenner; ein einzelner Punkt mit höchstens 2 Nachkommastellen als Dezimalpunkt.
 */
export function parseEuroToCents(input: unknown): number | null {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) return null;
    const cents = Math.round(input * 100);
    return cents > 0 && cents <= MAX_CENTS ? cents : null;
  }
  if (typeof input !== "string") return null;
  let t = input.replace(/\s|€|EUR/gi, "");
  if (!/^[0-9.,]+$/.test(t)) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, "");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents > 0 && cents <= MAX_CENTS ? cents : null;
}

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
export function formatEuro(cents: number): string {
  return euro.format(cents / 100);
}

export type PaymentInput = {
  direction: Direction;
  amountCents: number;
  occurredOn: string;
  dueOn: string | null;
  paidOn: string | null;
  category: string | null;
  counterparty: string | null;
  description: string | null;
  customerId: string | null;
  inquiryId: string | null;
};

function optionalText(v: unknown, max: number, label: string): Validation<string | null> {
  const t = cleanText(v);
  if (t === null || t === "") return { ok: true, value: null };
  if (t.length > max) return fail(`${label} ist zu lang (höchstens ${max} Zeichen).`);
  return { ok: true, value: t };
}

/**
 * Prüft eine Zahlung. `paid: true` = bezahlt am Tag `paidOn` (sonst am Buchungstag); `paid: false` = offen.
 * Schnellerfassung schickt nur direction, amount und paid: true.
 */
export function validatePayment(raw: unknown, todayKey: string): Validation<PaymentInput> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (r.direction !== "income" && r.direction !== "expense") return fail("Bitte wähle Einnahme oder Ausgabe.");
  const amountCents = parseEuroToCents(r.amount);
  if (amountCents === null) return fail("Bitte gib einen gültigen Betrag über 0 an (z. B. 120,50).");
  const occurredOn = r.occurredOn === undefined || r.occurredOn === "" ? todayKey : r.occurredOn;
  if (!isDateKey(occurredOn)) return fail("Bitte gib ein gültiges Datum an.");
  const dueOn = r.dueOn === undefined || r.dueOn === null || r.dueOn === "" ? null : r.dueOn;
  if (dueOn !== null && !isDateKey(dueOn)) return fail("Bitte gib ein gültiges Fälligkeitsdatum an.");
  const paid = r.paid !== false;
  const paidOnRaw = r.paidOn === undefined || r.paidOn === null || r.paidOn === "" ? occurredOn : r.paidOn;
  if (paid && !isDateKey(paidOnRaw)) return fail("Bitte gib ein gültiges Zahlungsdatum an.");
  const category = optionalText(r.category, 60, "Die Kategorie");
  if (!category.ok) return category;
  const counterparty = optionalText(r.counterparty, 120, "Der Name");
  if (!counterparty.ok) return counterparty;
  const description = optionalText(r.description, 500, "Die Beschreibung");
  if (!description.ok) return description;
  if (r.customerId !== undefined && r.customerId !== null && r.customerId !== "" && !isUuid(r.customerId)) return fail("Ungültiger Kunde.");
  if (r.inquiryId !== undefined && r.inquiryId !== null && r.inquiryId !== "" && !isUuid(r.inquiryId)) return fail("Ungültiger Auftrag.");
  return {
    ok: true,
    value: {
      direction: r.direction,
      amountCents,
      occurredOn,
      dueOn,
      paidOn: paid ? (paidOnRaw as string) : null,
      category: category.value,
      counterparty: counterparty.value,
      description: description.value,
      customerId: isUuid(r.customerId) ? r.customerId : null,
      inquiryId: isUuid(r.inquiryId) ? r.inquiryId : null,
    },
  };
}

export type PaymentStatus = "paid" | "open" | "overdue";

/** Fälligkeit: das eingetragene Datum; bei Rechnungen an Kunden ohne Datum der Tag der Rechnung + 14 Tage; sonst keine. */
export function dueDateOf(p: Pick<Payment, "direction" | "due_on" | "occurred_on">): string | null {
  if (p.due_on) return p.due_on;
  return p.direction === "income" ? addDaysKey(p.occurred_on, 14) : null;
}

/** Bezahlt, offen oder überfällig (offen und Fälligkeit liegt vor heute). */
export function paymentStatus(
  p: Pick<Payment, "paid_on" | "due_on" | "occurred_on" | "direction">,
  todayKey: string,
): PaymentStatus {
  if (p.paid_on) return "paid";
  const due = dueDateOf(p);
  return due !== null && due < todayKey ? "overdue" : "open";
}

export type FinanceSummary = {
  today: { income: number; expense: number; balance: number };
  month: { income: number; expense: number; balance: number };
  /** Offene Rechnungen an Kunden bzw. offene Rechnungen von Lieferanten. */
  receivablesOpen: number;
  payablesOpen: number;
  overdueReceivables: number;
  overduePayables: number;
  overdueCount: number;
};

/** Kennzahlen. Einnahmen und Ausgaben zählen am Zahlungstag (paid_on); Offenes steht getrennt. */
export function summarize(payments: Payment[], todayKey: string): FinanceSummary {
  const month = monthOfKey(todayKey);
  const out: FinanceSummary = {
    today: { income: 0, expense: 0, balance: 0 },
    month: { income: 0, expense: 0, balance: 0 },
    receivablesOpen: 0,
    payablesOpen: 0,
    overdueReceivables: 0,
    overduePayables: 0,
    overdueCount: 0,
  };
  for (const p of payments) {
    if (p.paid_on) {
      if (p.paid_on === todayKey) out.today[p.direction] += p.amount_cents;
      if (monthOfKey(p.paid_on) === month) out.month[p.direction] += p.amount_cents;
      continue;
    }
    const overdue = paymentStatus(p, todayKey) === "overdue";
    if (p.direction === "income") {
      out.receivablesOpen += p.amount_cents;
      if (overdue) out.overdueReceivables += p.amount_cents;
    } else {
      out.payablesOpen += p.amount_cents;
      if (overdue) out.overduePayables += p.amount_cents;
    }
    if (overdue) out.overdueCount++;
  }
  out.today.balance = out.today.income - out.today.expense;
  out.month.balance = out.month.income - out.month.expense;
  return out;
}

export type MonthPoint = { month: string; income: number; expense: number; balance: number; cumulative: number };

/** Die letzten `months` Monate (älteste zuerst) mit Einnahmen, Ausgaben, Saldo und laufendem Saldo seit Beginn des Zeitraums. */
export function monthlySeries(payments: Payment[], todayKey: string, months: number): MonthPoint[] {
  const current = monthOfKey(todayKey);
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) keys.push(addMonths(current, -i));
  const sums = new Map(keys.map((k) => [k, { income: 0, expense: 0 }]));
  let before = 0;
  for (const p of payments) {
    if (!p.paid_on) continue;
    const m = monthOfKey(p.paid_on);
    const signed = p.direction === "income" ? p.amount_cents : -p.amount_cents;
    const slot = sums.get(m);
    if (slot) slot[p.direction] += p.amount_cents;
    else if (m < keys[0]) before += signed;
  }
  let cumulative = before;
  return keys.map((month) => {
    const s = sums.get(month)!;
    cumulative += s.income - s.expense;
    return { month, income: s.income, expense: s.expense, balance: s.income - s.expense, cumulative };
  });
}

/** Summen je Kategorie für bezahlte Zahlungen im Zeitraum (einschließlich beider Tage), größte zuerst. */
export function categoryBreakdown(
  payments: Payment[],
  direction: Direction,
  fromKey: string,
  toKey: string,
): { category: string; total: number }[] {
  const sums = new Map<string, number>();
  for (const p of payments) {
    if (p.direction !== direction || !p.paid_on || p.paid_on < fromKey || p.paid_on > toKey) continue;
    const name = p.category?.trim() || NO_CATEGORY;
    sums.set(name, (sums.get(name) ?? 0) + p.amount_cents);
  }
  return [...sums.entries()].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total);
}

export type AgingBucket = { label: string; total: number; count: number };

/** Offene Forderungen an Kunden nach Alter der Überfälligkeit (Fälligkeit siehe dueDateOf). */
export function agingBuckets(payments: Payment[], todayKey: string): AgingBucket[] {
  const buckets: AgingBucket[] = [
    { label: "Noch nicht fällig", total: 0, count: 0 },
    { label: "1–30 Tage überfällig", total: 0, count: 0 },
    { label: "31–60 Tage überfällig", total: 0, count: 0 },
    { label: "Über 60 Tage überfällig", total: 0, count: 0 },
  ];
  for (const p of payments) {
    if (p.direction !== "income" || p.paid_on) continue;
    const due = dueDateOf(p) as string;
    const late = diffDays(due, todayKey);
    const i = late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : 3;
    buckets[i].total += p.amount_cents;
    buckets[i].count++;
  }
  return buckets;
}
