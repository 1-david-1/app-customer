import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { findConflicts, groupByBerlinDay } from "@/lib/appointments";
import { deleteAppointment, listAppointments } from "@/lib/appointments.functions";
import { berlinDayFrom, berlinWallTimeToDate, formatBerlinTime } from "@/lib/berlin-time";

export const Route = createFileRoute("/_authenticated/termine")({
  component: Termine,
});

const DAYS_AHEAD = 60;

function dayHeading(key: string): string {
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("de-DE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function Termine() {
  const qc = useQueryClient();
  const today = berlinDayFrom(new Date(), 0);
  const last = berlinDayFrom(new Date(), DAYS_AHEAD);
  const from = berlinWallTimeToDate(today.year, today.month, today.day, 0, 0).toISOString();
  const to = berlinWallTimeToDate(last.year, last.month, last.day, 0, 0).toISOString();

  const list = useQuery({ queryKey: ["appointments", from], queryFn: () => listAppointments({ data: { from, to } }) });
  const remove = useMutation({
    mutationFn: (id: string) => deleteAppointment({ data: { id } }),
    onSuccess: async () => {
      toast.success("Termin gelöscht.");
      await qc.invalidateQueries({ queryKey: ["appointments"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const items = list.data ?? [];
  const days = groupByBerlinDay(items);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-foreground">Termine</h1>
      <p className="text-sm text-muted-foreground">Die nächsten {DAYS_AHEAD} Tage. Neue Termine legst du auf der jeweiligen Anfrage an.</p>
      {list.isPending ? (
        <p className="text-sm text-muted-foreground">Wird geladen …</p>
      ) : list.isError ? (
        <p role="alert" className="text-sm text-destructive">Die Termine konnten nicht geladen werden. Bitte lade die Seite neu.</p>
      ) : days.size === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Keine Termine in den nächsten {DAYS_AHEAD} Tagen.</p>
      ) : (
        [...days.entries()].map(([key, dayItems]) => (
          <section key={key} aria-label={dayHeading(key)} className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">{key === today.key ? "Heute · " : ""}{dayHeading(key)}</h2>
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {dayItems.map((a) => {
                const clash = findConflicts(items.filter((o) => o.id !== a.id), a).length > 0;
                return (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
                    <span className="w-28 font-medium text-foreground">
                      {formatBerlinTime(a.starts_at)} – {formatBerlinTime(a.ends_at)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <Link to="/anfragen/$id" params={{ id: a.inquiry_id }} className="underline">{a.reference ?? "Anfrage"}</Link>
                      {a.customer_name ? <span className="text-muted-foreground"> · {a.customer_name}</span> : null}
                      {a.note ? <span className="block text-muted-foreground">{a.note}</span> : null}
                    </span>
                    {clash && <Badge variant="destructive">Überschneidung</Badge>}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={remove.isPending}
                      onClick={() => window.confirm("Diesen Termin löschen?") && remove.mutate(a.id)}
                    >
                      Löschen
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
