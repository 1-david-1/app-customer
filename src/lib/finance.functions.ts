import { createServerFn } from "@tanstack/react-start";
import { berlinDateKey } from "@/lib/berlin-time";
import { requireCompanyPermission } from "@/lib/company-middleware";
import { addMonths } from "@/lib/date-keys";
import {
  agingBuckets,
  categoryBreakdown,
  monthlySeries,
  paymentStatus,
  summarize,
  validatePayment,
  type AgingBucket,
  type FinanceSummary,
  type MonthPoint,
  type Payment,
  type PaymentStatus,
} from "@/lib/finance";
import { isDateKey } from "@/lib/date-keys";
import { isUuid } from "@/lib/validation";
import { one } from "@/lib/workspace-data";

const PAYMENT_COLUMNS = "id, direction, amount_cents, occurred_on, due_on, paid_on, category, counterparty, description, customer_id, inquiry_id";

function toPayment(r: Record<string, unknown>): Payment {
  return { ...(r as unknown as Payment), amount_cents: Number(r.amount_cents) };
}

export type FinanceOverview = {
  todayKey: string;
  summary: FinanceSummary;
  monthly: MonthPoint[];
  expenseByCategory: { category: string; total: number }[];
  incomeByCategory: { category: string; total: number }[];
  aging: AgingBucket[];
};

/** Kennzahlen und Diagrammdaten. Grundlage: alle offenen Posten und alles der letzten 12 Monate. */
export const getFinanceOverview = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("finance.read")])
  .handler(async ({ context }): Promise<FinanceOverview> => {
    const { supabase, companyId } = context;
    const todayKey = berlinDateKey(new Date());
    const month = todayKey.slice(0, 7);
    const from = `${addMonths(month, -11)}-01`;
    const { data, error } = await supabase
      .from("payments")
      .select(PAYMENT_COLUMNS)
      .eq("company_id", companyId)
      .or(`paid_on.is.null,paid_on.gte.${from},occurred_on.gte.${from}`)
      .limit(10000);
    if (error) throw new Error("Die Finanzen konnten nicht geladen werden");
    const payments = (data ?? []).map((r) => toPayment(r as Record<string, unknown>));
    const sixFrom = `${addMonths(month, -5)}-01`;
    return {
      todayKey,
      summary: summarize(payments, todayKey),
      monthly: monthlySeries(payments, todayKey, 6),
      expenseByCategory: categoryBreakdown(payments, "expense", sixFrom, todayKey),
      incomeByCategory: categoryBreakdown(payments, "income", sixFrom, todayKey),
      aging: agingBuckets(payments, todayKey),
    };
  });

export type PaymentRow = Payment & { status: PaymentStatus; customerName: string | null };

export const listPayments = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("finance.read")])
  .validator((data: unknown) => {
    const r = (data ?? {}) as { direction?: unknown; status?: unknown };
    return {
      direction: (r.direction === "income" || r.direction === "expense" ? r.direction : null) as "income" | "expense" | null,
      status: (r.status === "open" || r.status === "paid" || r.status === "overdue" ? r.status : null) as "open" | "paid" | "overdue" | null,
    };
  })
  .handler(async ({ data, context }): Promise<PaymentRow[]> => {
    const { supabase, companyId } = context;
    const todayKey = berlinDateKey(new Date());
    let q = supabase
      .from("payments")
      .select(`${PAYMENT_COLUMNS}, customer:customers(name)`)
      .eq("company_id", companyId)
      .order("occurred_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(400);
    if (data.direction) q = q.eq("direction", data.direction);
    if (data.status === "paid") q = q.not("paid_on", "is", null);
    if (data.status === "open" || data.status === "overdue") q = q.is("paid_on", null);
    const { data: rows, error } = await q;
    if (error) throw new Error("Zahlungen konnten nicht geladen werden");
    const list = (rows ?? []).map((r) => {
      const p = toPayment(r as Record<string, unknown>);
      return { ...p, status: paymentStatus(p, todayKey), customerName: one((r as unknown as { customer?: { name: string } | null }).customer ?? null)?.name ?? null };
    });
    return (data.status === "overdue" ? list.filter((p) => p.status === "overdue") : list).slice(0, 150);
  });

export const createPayment = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("finance.write")])
  .validator((data: unknown) => {
    const r = validatePayment(data, berlinDateKey(new Date()));
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId, userId } = context;
    const { data: created, error } = await supabase
      .from("payments")
      .insert({
        company_id: companyId,
        direction: data.direction,
        amount_cents: data.amountCents,
        occurred_on: data.occurredOn,
        due_on: data.dueOn,
        paid_on: data.paidOn,
        category: data.category,
        counterparty: data.counterparty,
        description: data.description,
        customer_id: data.customerId,
        inquiry_id: data.inquiryId,
        created_by: userId,
      })
      .select("id")
      .single();
    if (error?.code === "23503") throw new Error("Der Kunde oder Auftrag wurde nicht gefunden.");
    if (error || !created) throw new Error("Die Zahlung konnte nicht gespeichert werden");
    return { id: created.id as string };
  });

export const setPaymentPaid = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("finance.write")])
  .validator((data: unknown) => {
    const r = (data ?? {}) as { id?: unknown; paid?: unknown; paidOn?: unknown };
    if (!isUuid(r.id)) throw new Error("Ungültige Zahlung");
    const paidOn = r.paidOn === undefined || r.paidOn === null || r.paidOn === "" ? berlinDateKey(new Date()) : r.paidOn;
    if (!isDateKey(paidOn)) throw new Error("Bitte gib ein gültiges Zahlungsdatum an.");
    return { id: r.id, paid: r.paid !== false, paidOn };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: updated, error } = await supabase
      .from("payments")
      .update({ paid_on: data.paid ? data.paidOn : null })
      .eq("id", data.id)
      .eq("company_id", companyId)
      .select("id");
    if (error || !updated || updated.length === 0) throw new Error("Die Zahlung konnte nicht geändert werden");
    return { ok: true as const };
  });

export const deletePayment = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("finance.write")])
  .validator((data: unknown) => {
    const id = (data as { id?: unknown } | null)?.id;
    if (!isUuid(id)) throw new Error("Ungültige Zahlung");
    return { id };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { error } = await supabase.from("payments").delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error("Die Zahlung konnte nicht gelöscht werden");
    return { ok: true as const };
  });
