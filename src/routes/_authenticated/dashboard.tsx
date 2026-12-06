import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { formatBerlinDate } from "@/lib/berlin-time";
import { getDashboardStats } from "@/lib/settings.functions";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
});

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

function Dashboard() {
  const stats = useQuery({ queryKey: ["dashboard"], queryFn: () => getDashboardStats(), refetchInterval: 120_000 });

  if (stats.isPending) return <p className="text-sm text-muted-foreground">Wird geladen …</p>;
  if (stats.isError)
    return <p role="alert" className="text-sm text-destructive">Die Übersicht konnte nicht geladen werden. Bitte lade die Seite neu.</p>;

  const s = stats.data;
  const max = Math.max(1, ...s.perWeek.map((w) => w.count));
  const avg = s.avgResponseHours === null ? "–" : `${String(s.avgResponseHours).replace(".", ",")} Std.`;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-foreground">Übersicht</h1>

      {s.counts.failedEmails > 0 && (
        <p role="alert" className="rounded-md border border-amber-500/50 bg-amber-50 p-3 text-sm text-amber-900">
          Bei {s.counts.failedEmails} E-Mail(s) ist der Versand fehlgeschlagen. Die Anfragen sind gespeichert und im Posteingang sichtbar.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Tile label="Neue Anfragen" value={String(s.counts.new)} to="/posteingang" />
        <Tile label="Überfällig" value={String(s.counts.overdue)} tone={s.counts.overdue > 0 ? "alert" : undefined} to="/posteingang" />
        <Tile label="Zur Prüfung markiert" value={String(s.counts.needsReview)} to="/posteingang" />
        <Tile label="Termine heute" value={String(s.appointmentsToday)} to="/termine" />
        <Tile label="Termine diese Woche" value={String(s.appointmentsWeek)} to="/termine" />
        <Tile label="Ø Zeit bis zur ersten Reaktion (90 Tage)" value={avg} />
      </div>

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
    </div>
  );
}
