import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import { formatBerlinDate } from "@/lib/berlin-time";
import { getCapacity, listCommittedOrders, setEstimatedHours } from "@/lib/capacity.functions";
import { STATUS_LABEL_DE } from "@/lib/inquiry-status";
import { SELECT_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/kapazitaet")({
  component: Kapazitaet,
});

const chartConfig = {
  capacityHours: { label: "Kapazität (Std.)", color: "var(--chart-2)" },
  scheduledHours: { label: "Geplante Einsätze (Std.)", color: "var(--chart-1)" },
} satisfies ChartConfig;

const hours = (n: number) => `${n.toLocaleString("de-DE", { maximumFractionDigits: 1 })} Std.`;

function Bar100({ pct, over }: { pct: number; over?: boolean }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(pct, 100)} aria-label={`Auslastung ${pct} Prozent`}>
      <div className={cn("h-full rounded-full", over || pct > 100 ? "bg-destructive" : pct >= 85 ? "bg-amber-500" : "bg-primary")} style={{ width: `${Math.min(pct, 100)}%` }} />
    </div>
  );
}

/** Wie viel Arbeit kann die Firma noch annehmen? Aus Mitarbeitern, Abwesenheiten, geplanten Einsätzen und laufenden Aufträgen. */
function Kapazitaet() {
  const [weeks, setWeeks] = useState(4);
  const capacity = useQuery({ queryKey: ["capacity", weeks], queryFn: () => getCapacity({ data: { weeks } }) });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Kapazität</h1>
          <p className="text-sm text-muted-foreground">Wie viele Aufträge kannst du noch annehmen?</p>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="weeks" className="text-sm font-medium">Zeitraum</label>
          <select id="weeks" className={cn(SELECT_CLASS, "w-40")} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {[2, 4, 8, 12].map((w) => (
              <option key={w} value={w}>Nächste {w} Wochen</option>
            ))}
          </select>
        </div>
      </div>

      {capacity.isPending ? (
        <p className="text-sm text-muted-foreground">Wird berechnet …</p>
      ) : capacity.isError ? (
        <p role="alert" className="text-sm text-destructive">Die Kapazität konnte nicht berechnet werden. Bitte lade die Seite neu.</p>
      ) : capacity.data.result.activeEmployees === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Es gibt noch keine aktiven Mitarbeiter. <Link to="/mitarbeiter" className="underline">Lege Mitarbeiter an</Link>, damit die Kapazität berechnet werden kann.
        </p>
      ) : (
        <CapacityContent data={capacity.data} weeks={weeks} />
      )}

      <CommittedOrders />
    </div>
  );
}

function CapacityContent({ data, weeks }: { data: NonNullable<ReturnType<typeof useQuery<Awaited<ReturnType<typeof getCapacity>>>>["data"]>; weeks: number }) {
  const r = data.result;
  const chart = r.perWeek.map((w) => ({ ...w, label: formatBerlinDate(w.weekStart).slice(0, 5) }));

  return (
    <>
      <section aria-label="Noch freie Kapazität" className={cn("rounded-lg border p-5", r.overbooked ? "border-destructive/40 bg-destructive/5" : "border-primary/30 bg-accent")}>
        <p className="text-sm text-muted-foreground">In den nächsten {weeks} Wochen kannst du noch ungefähr</p>
        <p className="text-4xl font-semibold text-foreground">
          {r.ordersPossible} {r.ordersPossible === 1 ? "Auftrag" : "Aufträge"}
        </p>
        <p className="mb-3 text-sm text-muted-foreground">
          annehmen ({hours(r.freeHours)} frei, geteilt durch {hours(r.avgOrderHours)} je Auftrag).
        </p>
        <Bar100 pct={r.utilizationPct} over={r.overbooked} />
        <p className="mt-2 text-sm text-foreground">
          Auslastung {r.utilizationPct} % ({hours(r.bookedHours)} von {hours(r.capacityHours)})
        </p>
        {r.overbooked && (
          <p role="alert" className="mt-2 text-sm font-medium text-destructive">
            Achtung: Das Team ist über den Puffer hinaus ausgelastet. Neue Aufträge würden sich verschieben.
          </p>
        )}
        {data.newRequests > 0 && (
          <p className="mt-2 text-sm text-muted-foreground">
            {data.newRequests} neue {data.newRequests === 1 ? "Anfrage wartet" : "Anfragen warten"} noch auf Annahme und {data.newRequests === 1 ? "ist" : "sind"} hier nicht eingerechnet
            (ca. {hours(data.newRequests * r.avgOrderHours)}).
          </p>
        )}
      </section>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Kapazität", value: hours(r.capacityHours), sub: `${r.activeEmployees} ${r.activeEmployees === 1 ? "Mitarbeiter" : "Mitarbeiter"}, ohne Abwesenheit` },
          { label: "Puffer", value: hours(r.bufferHours), sub: `${data.settings.capacityBufferPct} % bleiben frei` },
          { label: "Gebucht", value: hours(r.bookedHours), sub: `Einsätze ${hours(r.scheduledHours)} · Aufträge ${hours(r.backlogHours)}` },
          { label: "Frei", value: hours(r.freeHours), sub: "nach Puffer" },
        ].map((k) => (
          <div key={k.label} className="rounded-lg border border-border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{k.label}</dt>
            <dd className="text-xl font-semibold text-foreground">{k.value}</dd>
            <p className="text-xs text-muted-foreground">{k.sub}</p>
          </div>
        ))}
      </dl>

      <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="wochen">
        <h2 id="wochen" className="mb-3 text-base font-semibold">Kapazität und geplante Einsätze je Woche</h2>
        <ChartContainer config={chartConfig} className="h-64 w-full">
          <BarChart data={chart} accessibilityLayer>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} width={36} />
            <ChartTooltip content={<ChartTooltipContent />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Bar dataKey="capacityHours" fill="var(--color-capacityHours)" radius={3} />
            <Bar dataKey="scheduledHours" fill="var(--color-scheduledHours)" radius={3} />
          </BarChart>
        </ChartContainer>
        <p className="mt-1 text-xs text-muted-foreground">Wochen beginnen montags. Die erste Woche zeigt nur die Tage ab heute.</p>
      </section>

      <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="ma">
        <h2 id="ma" className="mb-3 text-base font-semibold">Auslastung je Mitarbeiter</h2>
        <ul className="space-y-3">
          {r.perEmployee.map((e) => (
            <li key={e.employeeId} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[12rem_1fr_9rem]">
              <span className="truncate text-sm font-medium">{e.name}</span>
              <Bar100 pct={e.utilizationPct} />
              <span className="text-sm text-muted-foreground">{e.utilizationPct} % · {hours(e.scheduledHours)} von {hours(e.capacityHours)}</span>
            </li>
          ))}
        </ul>
      </section>

      <details className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">So wird gerechnet</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Kapazität: Wochenstunden jedes aktiven Mitarbeiters an seinen Arbeitstagen, ohne Tage der Abwesenheit.</li>
          <li>Gebucht: der größere Wert aus geplanten Einsätzen und geschätztem Aufwand der laufenden Aufträge (so wird nichts doppelt gezählt).</li>
          <li>Laufende Aufträge sind angenommene, noch nicht erledigte (In Bearbeitung, Angebot gesendet, Termin vereinbart). Ohne Schätzung gilt der Standardaufwand.</li>
          <li>Frei: Kapazität minus Puffer minus Gebucht. Aufträge: Frei geteilt durch den Standardaufwand, abgerundet.</li>
          <li>Standardaufwand und Puffer änderst du in den <Link to="/einstellungen" className="underline">Einstellungen</Link>.</li>
        </ul>
      </details>
    </>
  );
}

/** Laufende Aufträge mit Aufwand-Schätzung: Grundlage der Auslastung. */
function CommittedOrders() {
  const qc = useQueryClient();
  const orders = useQuery({ queryKey: ["committed-orders"], queryFn: () => listCommittedOrders() });
  const save = useMutation({
    mutationFn: (v: { inquiryId: string; hours: string }) => setEstimatedHours({ data: v }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["committed-orders"] }), qc.invalidateQueries({ queryKey: ["capacity"] })]);
      toast.success("Aufwand gespeichert.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="auftraege">
      <h2 id="auftraege" className="text-base font-semibold">Laufende Aufträge</h2>
      <p className="mb-3 text-sm text-muted-foreground">Schätze den Aufwand je Auftrag in Stunden. Ohne Schätzung rechnet die App mit dem Standardaufwand.</p>
      {orders.isPending ? (
        <p className="text-sm text-muted-foreground">Wird geladen …</p>
      ) : orders.isError ? (
        <p role="alert" className="text-sm text-destructive">Die Aufträge konnten nicht geladen werden.</p>
      ) : orders.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">Keine laufenden Aufträge.</p>
      ) : (
        <ul className="divide-y divide-border">
          {orders.data.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2 text-sm">
              <Link to="/anfragen/$id" params={{ id: o.id }} className="font-medium underline">{o.reference}</Link>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{o.customerName} · {STATUS_LABEL_DE[o.status]}</span>
              <HoursField key={`${o.id}-${o.estimatedHours}`} id={o.id} value={o.estimatedHours} pending={save.isPending} onSave={(h) => save.mutate({ inquiryId: o.id, hours: h })} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function HoursField({ id, value, pending, onSave }: { id: string; value: number | null; pending: boolean; onSave: (hours: string) => void }) {
  const [text, setText] = useState(value === null ? "" : String(value).replace(".", ","));
  const dirty = text.trim() !== (value === null ? "" : String(value).replace(".", ","));
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(text);
      }}
    >
      <label htmlFor={`h-${id}`} className="sr-only">Geschätzter Aufwand in Stunden</label>
      <Input id={`h-${id}`} inputMode="decimal" className="h-8 w-20 text-right" placeholder="Std." value={text} onChange={(e) => setText(e.target.value)} />
      <span className="text-muted-foreground">Std.</span>
      <Button type="submit" size="sm" variant="outline" disabled={!dirty || pending}>Speichern</Button>
    </form>
  );
}
