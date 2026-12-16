import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { PaymentForm } from "@/components/finance/payment-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatBerlinDate } from "@/lib/berlin-time";
import { getCapacity, getOrderFlow } from "@/lib/capacity.functions";
import { deletePayment, getFinanceOverview, listPayments, setPaymentPaid } from "@/lib/finance.functions";
import { formatEuro, type PaymentStatus } from "@/lib/finance";
import { SELECT_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/finanzen")({
  component: Finanzen,
});

const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const monthLabel = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}`;
const euros = (cents: number) => cents / 100;
const axisEuro = (v: number) => `${v.toLocaleString("de-DE")} €`;

const cashConfig = {
  income: { label: "Einnahmen", color: "var(--chart-1)" },
  expense: { label: "Ausgaben", color: "var(--chart-5)" },
} satisfies ChartConfig;
const balanceConfig = { cumulative: { label: "Saldo", color: "var(--chart-2)" } } satisfies ChartConfig;
const categoryConfig = { total: { label: "Ausgaben", color: "var(--chart-5)" } } satisfies ChartConfig;
const agingConfig = { total: { label: "Offen", color: "var(--chart-3)" } } satisfies ChartConfig;
const usageConfig = { utilizationPct: { label: "Auslastung (%)", color: "var(--chart-1)" } } satisfies ChartConfig;
const flowConfig = {
  created: { label: "Neue Anfragen", color: "var(--chart-2)" },
  done: { label: "Erledigt", color: "var(--chart-1)" },
} satisfies ChartConfig;

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "bad" | "good" }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={cn("text-xl font-semibold", tone === "bad" ? "text-destructive" : "text-foreground")}>{value}</dd>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function ChartCard({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <h3 className="mb-3 text-base font-semibold">{title}</h3>
      {children}
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </section>
  );
}

function Finanzen() {
  const overview = useQuery({ queryKey: ["finance"], queryFn: () => getFinanceOverview() });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Finanzen</h1>
        <p className="text-sm text-muted-foreground">Einnahmen und Ausgaben im Blick, offene Posten und Auslastung.</p>
      </div>

      <PaymentForm />

      {overview.isPending ? (
        <p className="text-sm text-muted-foreground">Wird geladen …</p>
      ) : overview.isError ? (
        <p role="alert" className="text-sm text-destructive">Die Finanzen konnten nicht geladen werden. Bitte lade die Seite neu.</p>
      ) : (
        <>
          <QuickCheck data={overview.data} />
          <Tabs defaultValue="uebersicht">
            <TabsList>
              <TabsTrigger value="uebersicht">Diagramme</TabsTrigger>
              <TabsTrigger value="zahlungen">Zahlungen</TabsTrigger>
              <TabsTrigger value="auslastung">Auslastung</TabsTrigger>
            </TabsList>
            <TabsContent value="uebersicht" className="mt-4">
              <Charts data={overview.data} />
            </TabsContent>
            <TabsContent value="zahlungen" className="mt-4">
              <Payments />
            </TabsContent>
            <TabsContent value="auslastung" className="mt-4">
              <Usage />
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

/** Schnellcheck: Heute, dieser Monat, offene und überfällige Posten. */
function QuickCheck({ data }: { data: Awaited<ReturnType<typeof getFinanceOverview>> }) {
  const s = data.summary;
  return (
    <section aria-label="Schnellcheck">
      <h2 className="mb-2 text-base font-semibold">Schnellcheck</h2>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-6">
        <Tile label="Heute eingenommen" value={formatEuro(s.today.income)} />
        <Tile label="Heute ausgegeben" value={formatEuro(s.today.expense)} />
        <Tile label="Monat: Einnahmen" value={formatEuro(s.month.income)} />
        <Tile label="Monat: Ausgaben" value={formatEuro(s.month.expense)} />
        <Tile label="Monat: Saldo" value={formatEuro(s.month.balance)} tone={s.month.balance < 0 ? "bad" : "good"} sub={s.month.balance < 0 ? "Im Minus" : "Im Plus"} />
        <Tile
          label="Offene Forderungen"
          value={formatEuro(s.receivablesOpen)}
          tone={s.overdueReceivables > 0 ? "bad" : undefined}
          sub={s.overdueReceivables > 0 ? `davon überfällig ${formatEuro(s.overdueReceivables)}` : "nichts überfällig"}
        />
        <Tile label="Offene Rechnungen an uns" value={formatEuro(s.payablesOpen)} tone={s.overduePayables > 0 ? "bad" : undefined} sub={s.overduePayables > 0 ? `davon überfällig ${formatEuro(s.overduePayables)}` : undefined} />
      </dl>
    </section>
  );
}

function Charts({ data }: { data: Awaited<ReturnType<typeof getFinanceOverview>> }) {
  const monthly = data.monthly.map((m) => ({ ...m, label: monthLabel(m.month), income: euros(m.income), expense: euros(m.expense), cumulative: euros(m.cumulative) }));
  const expenses = data.expenseByCategory.slice(0, 8).map((c) => ({ ...c, total: euros(c.total) }));
  const aging = data.aging.map((b) => ({ ...b, total: euros(b.total) }));
  const empty = data.monthly.every((m) => m.income === 0 && m.expense === 0);

  if (empty && data.aging.every((b) => b.count === 0)) {
    return <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Noch keine Zahlungen. Buche oben die erste Einnahme oder Ausgabe, dann erscheinen hier die Diagramme.</p>;
  }
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <ChartCard title="Einnahmen und Ausgaben je Monat" note="Letzte 6 Monate, nach Zahlungsdatum.">
        <ChartContainer config={cashConfig} className="h-64 w-full">
          <BarChart data={monthly} accessibilityLayer>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} width={64} tickFormatter={axisEuro} />
            <ChartTooltip content={<ChartTooltipContent formatter={(v) => formatEuro(Number(v) * 100)} />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="income" fill="var(--color-income)" radius={3} />
            <Bar dataKey="expense" fill="var(--color-expense)" radius={3} />
          </BarChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard title="Saldo im Verlauf" note="Laufender Saldo aller bezahlten Einnahmen und Ausgaben.">
        <ChartContainer config={balanceConfig} className="h-64 w-full">
          <AreaChart data={monthly} accessibilityLayer>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} width={64} tickFormatter={axisEuro} />
            <ChartTooltip content={<ChartTooltipContent formatter={(v) => formatEuro(Number(v) * 100)} />} />
            <Area dataKey="cumulative" type="monotone" stroke="var(--color-cumulative)" fill="var(--color-cumulative)" fillOpacity={0.2} />
          </AreaChart>
        </ChartContainer>
      </ChartCard>

      <ChartCard title="Ausgaben nach Kategorie" note="Letzte 6 Monate.">
        {expenses.length === 0 ? (
          <p className="text-sm text-muted-foreground">Noch keine bezahlten Ausgaben.</p>
        ) : (
          <ChartContainer config={categoryConfig} className="w-full" style={{ height: Math.max(160, expenses.length * 36 + 40) }}>
            <BarChart data={expenses} layout="vertical" accessibilityLayer margin={{ left: 8 }}>
              <CartesianGrid horizontal={false} />
              <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={axisEuro} />
              <YAxis type="category" dataKey="category" tickLine={false} axisLine={false} width={150} />
              <ChartTooltip content={<ChartTooltipContent formatter={(v) => formatEuro(Number(v) * 100)} />} />
              <Bar dataKey="total" fill="var(--color-total)" radius={3} />
            </BarChart>
          </ChartContainer>
        )}
      </ChartCard>

      <ChartCard title="Offene Forderungen nach Alter" note="Rechnungen an Kunden, die noch nicht bezahlt sind. Ohne Fälligkeit gilt: Rechnungsdatum plus 14 Tage.">
        <ChartContainer config={agingConfig} className="h-64 w-full">
          <BarChart data={aging} accessibilityLayer>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} interval={0} tick={{ fontSize: 11 }} />
            <YAxis tickLine={false} axisLine={false} width={64} tickFormatter={axisEuro} />
            <ChartTooltip content={<ChartTooltipContent formatter={(v) => formatEuro(Number(v) * 100)} />} />
            <Bar dataKey="total" fill="var(--color-total)" radius={3} />
          </BarChart>
        </ChartContainer>
      </ChartCard>
    </div>
  );
}

const STATUS_BADGE: Record<PaymentStatus, { label: string; className: string }> = {
  paid: { label: "Bezahlt", className: "border-emerald-300 bg-emerald-50 text-emerald-900" },
  open: { label: "Offen", className: "border-sky-300 bg-sky-50 text-sky-900" },
  overdue: { label: "Überfällig", className: "border-rose-300 bg-rose-50 text-rose-900" },
};

function Payments() {
  const qc = useQueryClient();
  const [direction, setDirection] = useState<"" | "income" | "expense">("");
  const [status, setStatus] = useState<"" | "open" | "paid" | "overdue">("");
  const list = useQuery({
    queryKey: ["payments", direction, status],
    queryFn: () => listPayments({ data: { direction: direction || undefined, status: status || undefined } }),
  });
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["finance"] }), qc.invalidateQueries({ queryKey: ["payments"] })]);
  const markPaid = useMutation({
    mutationFn: (v: { id: string; paid: boolean }) => setPaymentPaid({ data: v }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({ mutationFn: (id: string) => deletePayment({ data: { id } }), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="pay-dir">Art</label>
        <select id="pay-dir" className={cn(SELECT_CLASS, "w-40")} value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)}>
          <option value="">Einnahmen und Ausgaben</option>
          <option value="income">Nur Einnahmen</option>
          <option value="expense">Nur Ausgaben</option>
        </select>
        <label className="sr-only" htmlFor="pay-status">Status</label>
        <select id="pay-status" className={cn(SELECT_CLASS, "w-40")} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="">Alle Status</option>
          <option value="open">Offen</option>
          <option value="overdue">Überfällig</option>
          <option value="paid">Bezahlt</option>
        </select>
      </div>
      {list.isPending ? (
        <p className="text-sm text-muted-foreground">Wird geladen …</p>
      ) : list.isError ? (
        <p role="alert" className="text-sm text-destructive">Die Zahlungen konnten nicht geladen werden.</p>
      ) : list.data.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Keine Zahlungen gefunden.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {list.data.map((p) => {
            const badge = STATUS_BADGE[p.status];
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
                <span className="w-24 text-muted-foreground">{formatBerlinDate(p.paid_on ?? p.occurred_on)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">{p.description || p.counterparty || (p.direction === "income" ? "Einnahme" : "Ausgabe")}</span>
                  <span className="block truncate text-muted-foreground">
                    {[p.category, p.counterparty && p.description ? p.counterparty : null, p.customerName, p.due_on && !p.paid_on ? `fällig ${formatBerlinDate(p.due_on)}` : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <Badge variant="outline" className={badge.className}>{badge.label}</Badge>
                <span className={cn("w-28 text-right font-semibold tabular-nums", p.direction === "income" ? "text-primary" : "text-destructive")}>
                  {p.direction === "income" ? "+" : "−"}{formatEuro(p.amount_cents)}
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="outline" disabled={markPaid.isPending} onClick={() => markPaid.mutate({ id: p.id, paid: !p.paid_on })}>
                    {p.paid_on ? "Wieder öffnen" : "Als bezahlt"}
                  </Button>
                  <Button size="sm" variant="ghost" className="text-destructive" disabled={remove.isPending} onClick={() => window.confirm("Diese Zahlung löschen?") && remove.mutate(p.id)}>
                    Löschen
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Es werden bis zu 150 Zahlungen angezeigt, die neuesten zuerst.</p>
    </div>
  );
}

/** Nutzungsgrafiken: Auslastung der Kapazität und Anfragen pro Woche. */
function Usage() {
  const capacity = useQuery({ queryKey: ["capacity", 8], queryFn: () => getCapacity({ data: { weeks: 8 } }) });
  const flow = useQuery({ queryKey: ["order-flow"], queryFn: () => getOrderFlow() });
  const util = (capacity.data?.result.perWeek ?? []).map((w) => ({ ...w, label: formatBerlinDate(w.weekStart).slice(0, 5) }));
  const flowData = (flow.data ?? []).map((w) => ({ ...w, label: formatBerlinDate(w.weekStart).slice(0, 5) }));
  const noTeam = capacity.data && capacity.data.result.activeEmployees === 0;

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <ChartCard title="Auslastung der Kapazität je Woche" note="Anteil der Arbeitszeit, der durch geplante Einsätze belegt ist (nächste 8 Wochen).">
        {capacity.isPending ? (
          <p className="text-sm text-muted-foreground">Wird berechnet …</p>
        ) : noTeam ? (
          <p className="text-sm text-muted-foreground">Ohne aktive Mitarbeiter gibt es keine Auslastung. Lege sie unter „Mitarbeiter“ an.</p>
        ) : (
          <ChartContainer config={usageConfig} className="h-64 w-full">
            <BarChart data={util} accessibilityLayer>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} />
              <YAxis tickLine={false} axisLine={false} width={44} domain={[0, 100]} tickFormatter={(v) => `${v} %`} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Bar dataKey="utilizationPct" fill="var(--color-utilizationPct)" radius={3} />
            </BarChart>
          </ChartContainer>
        )}
      </ChartCard>

      <ChartCard title="Anfragen pro Woche" note="Neu eingegangen und erledigt, letzte 8 Wochen.">
        {flow.isPending ? (
          <p className="text-sm text-muted-foreground">Wird geladen …</p>
        ) : (
          <ChartContainer config={flowConfig} className="h-64 w-full">
            <BarChart data={flowData} accessibilityLayer>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} />
              <YAxis tickLine={false} axisLine={false} width={32} allowDecimals={false} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="created" fill="var(--color-created)" radius={3} />
              <Bar dataKey="done" fill="var(--color-done)" radius={3} />
            </BarChart>
          </ChartContainer>
        )}
      </ChartCard>
    </div>
  );
}
