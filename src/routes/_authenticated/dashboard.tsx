import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatBerlinDate, formatBerlinDateTime } from "@/lib/berlin-time";
import { getCapacity } from "@/lib/capacity.functions";
import { DASHBOARD_WIDGETS, defaultLayout, moveWidget, type WidgetId, type WidgetState } from "@/lib/dashboard-layout";
import { employeeStatus } from "@/lib/employees";
import { getEmployeesOverview } from "@/lib/employees.functions";
import { getFinanceOverview } from "@/lib/finance.functions";
import { formatEuro } from "@/lib/finance";
import { can, type CompanyPermission } from "@/lib/rbac";
import { getDashboardStats } from "@/lib/settings.functions";
import { getDashboardLayout, saveDashboardLayout } from "@/lib/workspace.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
});

/** Welches Recht ein Baustein braucht und wie breit er ist. */
const WIDGET_META: Record<WidgetId, { permission: CompanyPermission; wide: boolean }> = {
  inquiries: { permission: "orders.read", wide: true },
  appointments: { permission: "orders.read", wide: false },
  capacity: { permission: "capacity.read", wide: false },
  employees: { permission: "employees.read", wide: false },
  finance: { permission: "finance.read", wide: false },
  weekly_chart: { permission: "orders.read", wide: true },
};

function Tile({ label, value, tone, to }: { label: string; value: string; tone?: "alert"; to?: "/posteingang" | "/termine" }) {
  const body = (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={`mt-1 text-3xl font-semibold ${tone === "alert" ? "text-destructive" : "text-foreground"}`}>{value}</p>
    </div>
  );
  return to === "/posteingang" ? (
    <Link to="/posteingang" search={{ bucket: "open" }} className="block hover:opacity-90">{body}</Link>
  ) : to ? (
    <Link to={to} className="block hover:opacity-90">{body}</Link>
  ) : (
    body
  );
}

function Card({ title, to, linkLabel, children }: { title: string; to: "/kapazitaet" | "/mitarbeiter" | "/finanzen"; linkLabel: string; children: ReactNode }) {
  return (
    <section className="flex h-full flex-col rounded-lg border border-border bg-card p-4" aria-label={title}>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        <Link to={to} className="text-sm text-muted-foreground underline">{linkLabel}</Link>
      </div>
      {children}
    </section>
  );
}

function Loading() {
  return <p className="text-sm text-muted-foreground">Wird geladen …</p>;
}
function Failed() {
  return <p role="alert" className="text-sm text-destructive">Konnte nicht geladen werden.</p>;
}

function InquiriesWidget() {
  const stats = useQuery({ queryKey: ["dashboard"], queryFn: () => getDashboardStats(), refetchInterval: 120_000 });
  if (stats.isPending) return <Loading />;
  if (stats.isError) return <Failed />;
  const s = stats.data;
  const avg = s.avgResponseHours === null ? "–" : `${String(s.avgResponseHours).replace(".", ",")} Std.`;
  return (
    <div className="space-y-4">
      {s.counts.failedEmails > 0 && (
        <p role="alert" className="rounded-md border border-amber-500/50 bg-amber-50 p-3 text-sm text-amber-900">
          Bei {s.counts.failedEmails} E-Mail(s) ist der Versand fehlgeschlagen. Die Anfragen sind gespeichert und im Posteingang sichtbar.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Neue Anfragen" value={String(s.counts.new)} to="/posteingang" />
        <Tile label="Überfällig" value={String(s.counts.overdue)} tone={s.counts.overdue > 0 ? "alert" : undefined} to="/posteingang" />
        <Tile label="Zur Prüfung markiert" value={String(s.counts.needsReview)} to="/posteingang" />
        <Tile label="Ø Zeit bis zur ersten Reaktion (90 Tage)" value={avg} />
      </div>
    </div>
  );
}

function AppointmentsWidget() {
  const stats = useQuery({ queryKey: ["dashboard"], queryFn: () => getDashboardStats(), refetchInterval: 120_000 });
  if (stats.isPending) return <Loading />;
  if (stats.isError) return <Failed />;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Tile label="Termine heute" value={String(stats.data.appointmentsToday)} to="/termine" />
      <Tile label="Termine diese Woche" value={String(stats.data.appointmentsWeek)} to="/termine" />
    </div>
  );
}

function WeeklyChartWidget() {
  const stats = useQuery({ queryKey: ["dashboard"], queryFn: () => getDashboardStats(), refetchInterval: 120_000 });
  if (stats.isPending) return <Loading />;
  if (stats.isError) return <Failed />;
  const s = stats.data;
  const max = Math.max(1, ...s.perWeek.map((w) => w.count));
  return (
    <section aria-labelledby="chart-title" className="rounded-lg border border-border bg-card p-4">
      <h2 id="chart-title" className="mb-4 text-base font-semibold">Anfragen pro Woche</h2>
      <ol className="flex h-40 items-end gap-2" aria-label="Anfragen der letzten 8 Wochen">
        {s.perWeek.map((w) => (
          <li key={w.weekStart} className="flex h-full flex-1 flex-col justify-end text-center">
            <span className="mb-1 text-xs text-foreground">{w.count}</span>
            <div
              className="w-full rounded-t bg-primary"
              style={{ height: `${Math.max(2, (w.count / max) * 100)}%`, opacity: w.count === 0 ? 0.25 : 1 }}
              role="img"
              aria-label={`Woche ab ${formatBerlinDate(`${w.weekStart}T12:00:00Z`)}: ${w.count} Anfragen`}
            />
            <span className="mt-1 text-[11px] text-muted-foreground">{formatBerlinDate(`${w.weekStart}T12:00:00Z`).slice(0, 5)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function CapacityWidget() {
  const q = useQuery({ queryKey: ["capacity", 4], queryFn: () => getCapacity({ data: { weeks: 4 } }), refetchInterval: 300_000 });
  return (
    <Card title="Kapazität" to="/kapazitaet" linkLabel="Details">
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <Failed />
      ) : q.data.result.activeEmployees === 0 ? (
        <p className="text-sm text-muted-foreground">Lege Mitarbeiter an, um die Kapazität zu sehen.</p>
      ) : (
        <>
          <p className="text-3xl font-semibold text-foreground">
            ca. {q.data.result.ordersPossible} {q.data.result.ordersPossible === 1 ? "Auftrag" : "Aufträge"}
          </p>
          <p className="mb-3 text-sm text-muted-foreground">noch annehmbar in den nächsten 4 Wochen</p>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(q.data.result.utilizationPct, 100)} aria-label="Auslastung">
            <div className={cn("h-full rounded-full", q.data.result.overbooked ? "bg-destructive" : "bg-primary")} style={{ width: `${Math.min(q.data.result.utilizationPct, 100)}%` }} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">Auslastung {q.data.result.utilizationPct} %{q.data.result.overbooked ? " · überbucht" : ""}</p>
        </>
      )}
    </Card>
  );
}

function EmployeesWidget() {
  const q = useQuery({ queryKey: ["employees"], queryFn: () => getEmployeesOverview(), refetchInterval: 60_000 });
  return (
    <Card title="Mitarbeiter" to="/mitarbeiter" linkLabel="Alle ansehen">
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <Failed />
      ) : (
        (() => {
          const now = new Date(q.data.now);
          const rows = q.data.employees
            .filter((e) => e.active)
            .map((e) => ({
              e,
              s: employeeStatus(
                q.data.assignments.filter((a) => a.employee_id === e.id),
                q.data.absences.filter((a) => a.employee_id === e.id),
                now,
              ),
            }));
          if (rows.length === 0) return <p className="text-sm text-muted-foreground">Noch keine Mitarbeiter angelegt.</p>;
          const free = rows.filter((r) => r.s.state === "available").length;
          return (
            <>
              <p className="mb-2 text-sm text-muted-foreground">{free} von {rows.length} jetzt verfügbar</p>
              <ul className="space-y-1 text-sm">
                {rows.slice(0, 6).map(({ e, s }) => (
                  <li key={e.id} className="flex flex-wrap justify-between gap-x-3">
                    <span className="font-medium">{e.name}</span>
                    <span className="text-muted-foreground">
                      {s.state === "available" ? "frei" : s.state === "assigned" ? `im Einsatz bis ${formatBerlinDateTime(s.busyUntil!)}` : `abwesend bis ${formatBerlinDate(s.absence!.ends_on)}`}
                    </span>
                  </li>
                ))}
              </ul>
              {rows.length > 6 && <p className="mt-1 text-xs text-muted-foreground">und {rows.length - 6} weitere</p>}
            </>
          );
        })()
      )}
    </Card>
  );
}

function FinanceWidget() {
  const q = useQuery({ queryKey: ["finance"], queryFn: () => getFinanceOverview(), refetchInterval: 300_000 });
  return (
    <Card title="Finanzen (dieser Monat)" to="/finanzen" linkLabel="Details">
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <Failed />
      ) : (
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Einnahmen</dt><dd className="font-medium">{formatEuro(q.data.summary.month.income)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Ausgaben</dt><dd className="font-medium">{formatEuro(q.data.summary.month.expense)}</dd></div>
          <div className="flex justify-between border-t border-border pt-1"><dt className="font-medium">Saldo</dt><dd className={cn("font-semibold", q.data.summary.month.balance < 0 && "text-destructive")}>{formatEuro(q.data.summary.month.balance)}</dd></div>
          <div className="flex justify-between pt-2"><dt className="text-muted-foreground">Offene Forderungen</dt><dd className={cn("font-medium", q.data.summary.overdueReceivables > 0 && "text-destructive")}>{formatEuro(q.data.summary.receivablesOpen)}</dd></div>
        </dl>
      )}
    </Card>
  );
}

const WIDGET_VIEW: Record<WidgetId, () => ReactNode> = {
  inquiries: () => <InquiriesWidget />,
  appointments: () => <AppointmentsWidget />,
  capacity: () => <CapacityWidget />,
  employees: () => <EmployeesWidget />,
  finance: () => <FinanceWidget />,
  weekly_chart: () => <WeeklyChartWidget />,
};

function Dashboard() {
  const { role } = Route.useRouteContext();
  const qc = useQueryClient();
  const layout = useQuery({ queryKey: ["dashboard-layout"], queryFn: () => getDashboardLayout() });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<WidgetState[]>(defaultLayout());

  const save = useMutation({
    mutationFn: (widgets: WidgetState[]) => saveDashboardLayout({ data: { widgets } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["dashboard-layout"] });
      setEditing(false);
      toast.success("Deine Übersicht wurde gespeichert.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const allowed = (id: WidgetId) => can(role, WIDGET_META[id].permission);
  const current = layout.data ?? defaultLayout();
  const visible = current.filter((w) => w.visible && allowed(w.id));
  const label = (id: WidgetId) => DASHBOARD_WIDGETS.find((w) => w.id === id)!;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-foreground">Übersicht</h1>
        {!editing && layout.data && (
          <Button variant="outline" size="sm" onClick={() => { setDraft(layout.data); setEditing(true); }}>Übersicht anpassen</Button>
        )}
      </div>

      {editing && (
        <section aria-label="Übersicht anpassen" className="space-y-3 rounded-lg border border-primary/30 bg-accent p-4">
          <p className="text-sm text-foreground">Wähle, was du sehen möchtest, und lege die Reihenfolge fest.</p>
          <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {draft.filter((w) => allowed(w.id)).map((w, i, list) => (
              <li key={w.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--primary)]"
                    checked={w.visible}
                    onChange={(e) => setDraft((d) => d.map((x) => (x.id === w.id ? { ...x, visible: e.target.checked } : x)))}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{label(w.id).label}</span>
                    <span className="block truncate text-muted-foreground">{label(w.id).description}</span>
                  </span>
                </label>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" disabled={i === 0} aria-label={`${label(w.id).label} nach oben`} onClick={() => setDraft((d) => moveWidget(d, w.id, -1))}>
                  <ArrowUp className="h-4 w-4" aria-hidden />
                </Button>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" disabled={i === list.length - 1} aria-label={`${label(w.id).label} nach unten`} onClick={() => setDraft((d) => moveWidget(d, w.id, 1))}>
                  <ArrowDown className="h-4 w-4" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={save.isPending} onClick={() => save.mutate(draft)}>Speichern</Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(defaultLayout())}>Auf Standard zurücksetzen</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Abbrechen</Button>
          </div>
        </section>
      )}

      {layout.isPending ? (
        <Loading />
      ) : visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Alle Bausteine sind ausgeblendet. Über „Übersicht anpassen“ kannst du sie wieder einschalten.
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {visible.map((w) => (
            <div key={w.id} className={cn("min-w-0", WIDGET_META[w.id].wide && "lg:col-span-2")}>
              {WIDGET_VIEW[w.id]()}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
