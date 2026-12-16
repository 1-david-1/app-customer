import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AbsenceDialog, AssignmentDialog, EmployeeDialog } from "@/components/employees/employee-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatBerlinDate, formatBerlinDateTime } from "@/lib/berlin-time";
import {
  deleteAbsence,
  deleteAssignment,
  endAssignment,
  getEmployeesOverview,
  type EmployeesOverview,
} from "@/lib/employees.functions";
import {
  ABSENCE_LABEL_DE,
  WEEKDAY_SHORT_DE,
  dayStrip,
  employeeStatus,
  todayKeyOf,
  type DayCell,
  type Employee,
  type EmployeeStatus,
} from "@/lib/employees";
import { isoWeekdayOfKey } from "@/lib/date-keys";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/mitarbeiter")({
  component: Mitarbeiter,
});

const STATE_LABEL = { available: "Verfügbar", assigned: "Im Einsatz", absent: "Abwesend" } as const;
const STATE_CLASS = {
  available: "border-emerald-300 bg-emerald-50 text-emerald-900",
  assigned: "border-sky-300 bg-sky-50 text-sky-900",
  absent: "border-amber-300 bg-amber-50 text-amber-900",
} as const;
const CELL_CLASS: Record<DayCell["state"], string> = {
  free: "bg-emerald-100 text-emerald-900",
  assigned: "bg-sky-200 text-sky-900",
  absent: "bg-amber-200 text-amber-900",
  off: "bg-muted text-muted-foreground",
};
const CELL_LABEL: Record<DayCell["state"], string> = { free: "frei", assigned: "im Einsatz", absent: "abwesend", off: "kein Arbeitstag" };

/** Kurzer Satz zum Zustand: wo, bis wann, ab wann frei. */
function describeStatus(s: EmployeeStatus): { main: string; detail: string | null } {
  if (s.state === "assigned") {
    const where = s.current?.location ? ` (${s.current.location})` : "";
    return {
      main: `Im Einsatz: ${s.current?.title ?? "Einsatz"}${where}`,
      detail: s.busyUntil ? `Belegt bis ${formatBerlinDateTime(s.busyUntil)}. Danach wieder frei.` : null,
    };
  }
  if (s.state === "absent") {
    const reason = s.absence ? ABSENCE_LABEL_DE[s.absence.reason] : "Abwesend";
    return { main: `${reason}${s.absence ? ` bis ${formatBerlinDate(s.absence.ends_on)}` : ""}`, detail: s.busyUntil ? `Wieder frei ab ${formatBerlinDateTime(s.busyUntil)}.` : null };
  }
  return {
    main: "Jetzt frei",
    detail: s.freeUntil ? `Frei bis ${formatBerlinDateTime(s.freeUntil)}.` : "Aktuell ist nichts geplant.",
  };
}

function Mitarbeiter() {
  const qc = useQueryClient();
  const overview = useQuery({ queryKey: ["employees"], queryFn: () => getEmployeesOverview(), refetchInterval: 60_000 });
  const [showInactive, setShowInactive] = useState(false);
  const [employeeDialog, setEmployeeDialog] = useState<{ employee: Employee | null } | null>(null);
  const [assignFor, setAssignFor] = useState<Employee | null>(null);
  const [absenceFor, setAbsenceFor] = useState<Employee | null>(null);

  const refresh = async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ["employees"] }), qc.invalidateQueries({ queryKey: ["capacity"] })]);
  };
  const end = useMutation({
    mutationFn: (id: string) => endAssignment({ data: { id } }),
    onSuccess: async () => {
      await refresh();
      toast.success("Einsatz beendet. Die Person ist wieder frei.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = useMemo(() => {
    const data = overview.data;
    if (!data) return [];
    const now = new Date(data.now);
    return data.employees
      .filter((e) => showInactive || e.active)
      .map((e) => {
        const assignments = data.assignments.filter((a) => a.employee_id === e.id);
        const absences = data.absences.filter((a) => a.employee_id === e.id);
        return { employee: e, assignments, absences, status: employeeStatus(assignments, absences, now), strip: dayStrip(e, assignments, absences, todayKeyOf(now), 14) };
      });
  }, [overview.data, showInactive]);

  const counts = useMemo(() => {
    const c = { available: 0, assigned: 0, absent: 0 };
    for (const r of rows) if (r.employee.active) c[r.status.state]++;
    return c;
  }, [rows]);
  const hasInactive = (overview.data?.employees ?? []).some((e) => !e.active);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Mitarbeiter</h1>
          <p className="text-sm text-muted-foreground">Wer ist frei, wo ist wer eingesetzt und bis wann?</p>
        </div>
        <Button onClick={() => setEmployeeDialog({ employee: null })}>Mitarbeiter hinzufügen</Button>
      </div>

      {overview.isPending ? (
        <p className="text-sm text-muted-foreground">Wird geladen …</p>
      ) : overview.isError ? (
        <p role="alert" className="text-sm text-destructive">Die Mitarbeiter konnten nicht geladen werden. Bitte lade die Seite neu.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm" aria-label="Übersicht">
            <Badge variant="outline" className={STATE_CLASS.available}>{counts.available} verfügbar</Badge>
            <Badge variant="outline" className={STATE_CLASS.assigned}>{counts.assigned} im Einsatz</Badge>
            <Badge variant="outline" className={STATE_CLASS.absent}>{counts.absent} abwesend</Badge>
            {hasInactive && (
              <label className="ml-auto flex items-center gap-2 text-muted-foreground">
                <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
                Inaktive anzeigen
              </label>
            )}
          </div>

          {rows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              Noch keine Mitarbeiter. Lege den ersten an, damit Verfügbarkeit und Kapazität berechnet werden können.
            </p>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {rows.map(({ employee: e, assignments, absences, status, strip }) => {
                const text = describeStatus(status);
                const showNext = status.next && (!status.busyUntil || new Date(status.next.starts_at) >= status.busyUntil);
                return (
                  <li key={e.id} className={cn("space-y-3 rounded-lg border border-border bg-card p-4", !e.active && "opacity-70")}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-semibold text-foreground">{e.name}</h2>
                        <p className="truncate text-sm text-muted-foreground">
                          {[e.job_title, e.phone, `${String(e.weekly_hours).replace(".", ",")} Std./Woche`].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {e.active ? (
                        <Badge variant="outline" className={STATE_CLASS[status.state]}>{STATE_LABEL[status.state]}</Badge>
                      ) : (
                        <Badge variant="secondary">Inaktiv</Badge>
                      )}
                    </div>

                    {e.active && (
                      <div className="text-sm">
                        <p className="font-medium text-foreground">{text.main}</p>
                        {text.detail && <p className="text-muted-foreground">{text.detail}</p>}
                        {showNext && status.next && (
                          <p className="text-muted-foreground">
                            Nächster Einsatz: {status.next.title} am {formatBerlinDateTime(status.next.starts_at)}
                          </p>
                        )}
                      </div>
                    )}

                    <div>
                      <ol className="grid grid-cols-14 gap-0.5" style={{ gridTemplateColumns: "repeat(14, minmax(0, 1fr))" }} aria-label="Nächste 14 Tage">
                        {strip.map((cell) => (
                          <li
                            key={cell.key}
                            title={`${formatBerlinDate(cell.key)}: ${CELL_LABEL[cell.state]}${cell.titles.length ? ` (${cell.titles.join(", ")})` : ""}`}
                            className={cn("flex aspect-square items-center justify-center rounded-sm text-[10px] font-medium", CELL_CLASS[cell.state])}
                          >
                            <span aria-hidden>{WEEKDAY_SHORT_DE[isoWeekdayOfKey(cell.key) - 1][0]}</span>
                            <span className="sr-only">{`${formatBerlinDate(cell.key)}: ${CELL_LABEL[cell.state]}`}</span>
                          </li>
                        ))}
                      </ol>
                      <p className="mt-1 text-xs text-muted-foreground">Grün frei · Blau im Einsatz · Gelb abwesend · Grau kein Arbeitstag</p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {e.active && <Button size="sm" onClick={() => setAssignFor(e)}>Einsatz planen</Button>}
                      {e.active && (
                        <Button size="sm" variant="outline" onClick={() => setAbsenceFor(e)}>Abwesenheit</Button>
                      )}
                      {status.state !== "available" && status.current && new Date(status.current.starts_at) <= new Date(overview.data!.now) && (
                        <Button size="sm" variant="outline" disabled={end.isPending} onClick={() => end.mutate(status.current!.id)}>
                          Einsatz beenden
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setEmployeeDialog({ employee: e })}>Bearbeiten</Button>
                    </div>

                    {(assignments.length > 0 || absences.length > 0) && <Plan assignments={assignments} absences={absences} data={overview.data} onChanged={refresh} />}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <EmployeeDialog employee={employeeDialog?.employee ?? null} open={!!employeeDialog} onOpenChange={(o) => !o && setEmployeeDialog(null)} />
      <AssignmentDialog employee={assignFor} open={!!assignFor} onOpenChange={(o) => !o && setAssignFor(null)} />
      <AbsenceDialog employee={absenceFor} open={!!absenceFor} onOpenChange={(o) => !o && setAbsenceFor(null)} />
    </div>
  );
}

/** Geplante Einsätze und Abwesenheiten eines Mitarbeiters, zum Entfernen. */
function Plan({
  assignments,
  absences,
  data,
  onChanged,
}: {
  assignments: EmployeesOverview["assignments"];
  absences: EmployeesOverview["absences"];
  data: EmployeesOverview;
  onChanged: () => Promise<void>;
}) {
  const now = new Date(data.now);
  const todayKey = todayKeyOf(now);
  const upcoming = assignments.filter((a) => new Date(a.ends_at) > now);
  const futureAbsences = absences.filter((a) => a.ends_on >= todayKey);
  const delAssignment = useMutation({ mutationFn: (id: string) => deleteAssignment({ data: { id } }), onSuccess: onChanged, onError: (e: Error) => toast.error(e.message) });
  const delAbsence = useMutation({ mutationFn: (id: string) => deleteAbsence({ data: { id } }), onSuccess: onChanged, onError: (e: Error) => toast.error(e.message) });
  if (upcoming.length === 0 && futureAbsences.length === 0) return null;

  return (
    <details className="rounded-md border border-border text-sm">
      <summary className="cursor-pointer px-3 py-2 font-medium">
        Plan ({upcoming.length} {upcoming.length === 1 ? "Einsatz" : "Einsätze"}, {futureAbsences.length} Abwesenheit{futureAbsences.length === 1 ? "" : "en"})
      </summary>
      <ul className="divide-y divide-border border-t border-border">
        {upcoming.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{a.title}{a.location ? ` · ${a.location}` : ""}</span>
              <span className="block text-muted-foreground">{formatBerlinDateTime(a.starts_at)} bis {formatBerlinDateTime(a.ends_at)}</span>
            </span>
            <Button size="sm" variant="ghost" className="text-destructive" disabled={delAssignment.isPending} onClick={() => window.confirm("Diesen Einsatz entfernen?") && delAssignment.mutate(a.id)}>
              Entfernen
            </Button>
          </li>
        ))}
        {futureAbsences.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{ABSENCE_LABEL_DE[a.reason]}</span>
              <span className="block text-muted-foreground">
                {formatBerlinDate(a.starts_on)} bis {formatBerlinDate(a.ends_on)}{a.note ? ` · ${a.note}` : ""}
              </span>
            </span>
            <Button size="sm" variant="ghost" className="text-destructive" disabled={delAbsence.isPending} onClick={() => window.confirm("Diese Abwesenheit entfernen?") && delAbsence.mutate(a.id)}>
              Entfernen
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}
