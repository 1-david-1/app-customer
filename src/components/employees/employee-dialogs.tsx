import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseBerlinLocal } from "@/lib/appointments";
import { berlinDateKey, berlinDateTimeLocalValue } from "@/lib/berlin-time";
import {
  createAbsence,
  createAssignment,
  deleteEmployee,
  listOrderOptions,
  saveEmployee,
} from "@/lib/employees.functions";
import { ABSENCE_LABEL_DE, ABSENCE_REASONS, WEEKDAY_SHORT_DE, type AbsenceReason, type Employee } from "@/lib/employees";
import { SELECT_CLASS } from "@/lib/ui-classes";

const HOUR = 3_600_000;
const dialogClass = "max-w-lg sm:max-w-lg";

/** Mitarbeiter anlegen oder bearbeiten (Name, Funktion, Wochenstunden, Arbeitstage, aktiv). */
export function EmployeeDialog({ employee, open, onOpenChange }: { employee: Employee | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [phone, setPhone] = useState("");
  const [hours, setHours] = useState("40");
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [active, setActive] = useState(true);

  useEffect(() => {
    if (!open) return;
    setName(employee?.name ?? "");
    setJobTitle(employee?.job_title ?? "");
    setPhone(employee?.phone ?? "");
    setHours(String(employee?.weekly_hours ?? 40).replace(".", ","));
    setDays(employee?.work_days ?? [1, 2, 3, 4, 5]);
    setActive(employee?.active ?? true);
  }, [open, employee]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["employees"] });
  const save = useMutation({
    mutationFn: () => saveEmployee({ data: { id: employee?.id, name, jobTitle, phone, weeklyHours: hours, workDays: days, active } }),
    onSuccess: async () => {
      await Promise.all([refresh(), qc.invalidateQueries({ queryKey: ["capacity"] })]);
      toast.success("Gespeichert.");
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => deleteEmployee({ data: { id: employee!.id } }),
    onSuccess: async () => {
      await Promise.all([refresh(), qc.invalidateQueries({ queryKey: ["capacity"] })]);
      toast.success("Mitarbeiter gelöscht.");
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={dialogClass}>
        <DialogHeader>
          <DialogTitle>{employee ? "Mitarbeiter bearbeiten" : "Mitarbeiter hinzufügen"}</DialogTitle>
          <DialogDescription>Wochenstunden und Arbeitstage bestimmen, wie viel Kapazität die Person liefert.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="em-name">Name</Label>
            <Input id="em-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="em-job">Funktion (optional)</Label>
              <Input id="em-job" maxLength={120} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="em-phone">Telefon (optional)</Label>
              <Input id="em-phone" type="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="em-hours">Wochenstunden</Label>
            <Input id="em-hours" inputMode="decimal" required className="w-28" value={hours} onChange={(e) => setHours(e.target.value)} />
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Arbeitstage</legend>
            <div className="flex flex-wrap gap-2">
              {WEEKDAY_SHORT_DE.map((label, i) => {
                const day = i + 1;
                const on = days.includes(day);
                return (
                  <label
                    key={day}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm ${on ? "border-primary bg-accent font-medium" : "border-border"}`}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={on}
                      onChange={(e) => setDays((d) => (e.target.checked ? [...d, day].sort() : d.filter((x) => x !== day)))}
                    />
                    {label}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Aktiv (zählt für Kapazität und Einsatzplanung)
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending}>Speichern</Button>
            {employee && (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(`„${employee.name}“ mit allen Einsätzen und Abwesenheiten löschen? Wenn die Person nur nicht mehr arbeitet, setze sie lieber auf inaktiv.`)) remove.mutate();
                }}
              >
                Löschen
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Einsatz planen: wo, wie lange, optional zu einem Auftrag. Überschneidungen werden gemeldet, nicht verboten. */
export function AssignmentDialog({ employee, open, onOpenChange }: { employee: Employee | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const orders = useQuery({ queryKey: ["order-options"], queryFn: () => listOrderOptions(), enabled: open });
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [inquiryId, setInquiryId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const startHour = new Date(Math.ceil(Date.now() / HOUR) * HOUR);
    setTitle("");
    setLocation("");
    setInquiryId("");
    setNote("");
    setError(null);
    setStart(berlinDateTimeLocalValue(startHour));
    setEnd(berlinDateTimeLocalValue(new Date(startHour.getTime() + 4 * HOUR)));
  }, [open]);

  const create = useMutation({
    mutationFn: (v: { starts_at: string; ends_at: string }) =>
      createAssignment({ data: { employeeId: employee!.id, inquiryId: inquiryId || null, title, location, note, ...v } }),
    onSuccess: async (r) => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["employees"] }), qc.invalidateQueries({ queryKey: ["capacity"] })]);
      if (r.conflicts > 0 || r.absent) {
        toast.warning(
          [r.conflicts > 0 ? `Er überschneidet sich mit ${r.conflicts} anderen Einsatz/Einsätzen.` : "", r.absent ? "Die Person ist in dieser Zeit als abwesend eingetragen." : ""]
            .filter(Boolean)
            .join(" ")
            .replace(/^/, "Einsatz geplant. Achtung: "),
        );
      } else toast.success("Einsatz geplant.");
      onOpenChange(false);
    },
    onError: (e: Error) => setError(e.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const s = parseBerlinLocal(start);
    const en = parseBerlinLocal(end);
    if (!s || !en) return setError("Bitte gib Start und Ende an.");
    if (en <= s) return setError("Das Ende muss nach dem Start liegen.");
    create.mutate({ starts_at: s.toISOString(), ends_at: en.toISOString() });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={dialogClass}>
        <DialogHeader>
          <DialogTitle>Einsatz planen{employee ? `: ${employee.name}` : ""}</DialogTitle>
          <DialogDescription>Zeiten gelten als deutsche Ortszeit.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="as-title">Was wird gemacht?</Label>
            <Input id="as-title" required maxLength={160} placeholder="z. B. Hecke schneiden" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="as-loc">Einsatzort (optional)</Label>
            <Input id="as-loc" maxLength={200} value={location} onChange={(e) => setLocation(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="as-order">Zu Auftrag (optional)</Label>
            <select id="as-order" className={SELECT_CLASS} value={inquiryId} onChange={(e) => setInquiryId(e.target.value)}>
              <option value="">Ohne Auftrag</option>
              {(orders.data ?? []).map((o) => (
                <option key={o.id} value={o.id}>{o.reference}{o.customerName ? ` · ${o.customerName}` : ""}</option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="as-start">Start</Label>
              <Input id="as-start" type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="as-end">Ende</Label>
              <Input id="as-end" type="datetime-local" required value={end} onChange={(e) => setEnd(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="as-note">Notiz (optional)</Label>
            <Input id="as-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={create.isPending}>{create.isPending ? "Wird gespeichert …" : "Einsatz speichern"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Abwesenheit in ganzen Tagen eintragen (Urlaub, Fortbildung, nicht verfügbar). */
export function AbsenceDialog({ employee, open, onOpenChange }: { employee: Employee | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState<AbsenceReason>("vacation");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open) return;
    const today = berlinDateKey(new Date());
    setFrom(today);
    setTo(today);
    setReason("vacation");
    setNote("");
  }, [open]);

  const create = useMutation({
    mutationFn: () => createAbsence({ data: { employeeId: employee!.id, starts_on: from, ends_on: to, reason, note } }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["employees"] }), qc.invalidateQueries({ queryKey: ["capacity"] })]);
      toast.success("Abwesenheit eingetragen.");
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={dialogClass}>
        <DialogHeader>
          <DialogTitle>Abwesenheit{employee ? `: ${employee.name}` : ""}</DialogTitle>
          <DialogDescription>In dieser Zeit zählt die Person nicht zur Kapazität und gilt als nicht verfügbar.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ab-from">Von (einschließlich)</Label>
              <Input id="ab-from" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ab-to">Bis (einschließlich)</Label>
              <Input id="ab-to" type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ab-reason">Grund</Label>
            <select id="ab-reason" className={SELECT_CLASS} value={reason} onChange={(e) => setReason(e.target.value as AbsenceReason)}>
              {ABSENCE_REASONS.map((r) => (
                <option key={r} value={r}>{ABSENCE_LABEL_DE[r]}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ab-note">Notiz (optional)</Label>
            <Input id="ab-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button type="submit" disabled={create.isPending}>Abwesenheit speichern</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
