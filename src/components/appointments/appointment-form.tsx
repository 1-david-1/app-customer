import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseBerlinLocal, validateRange } from "@/lib/appointments";
import { berlinDateTimeLocalValue } from "@/lib/berlin-time";
import { createAppointment } from "@/lib/appointments.functions";

const HOUR = 3_600_000;

/** Termin zu einer Anfrage anlegen. Zeiten gelten als deutsche Ortszeit. */
export function AppointmentForm({ inquiryId, onCreated }: { inquiryId: string; onCreated: () => void }) {
  const nextHour = new Date(Math.ceil(Date.now() / HOUR) * HOUR);
  const [start, setStart] = useState(berlinDateTimeLocalValue(nextHour));
  const [end, setEnd] = useState(berlinDateTimeLocalValue(new Date(nextHour.getTime() + HOUR)));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const s = parseBerlinLocal(start);
    const en = parseBerlinLocal(end);
    if (!s || !en) return setError("Bitte gib Start und Ende an.");
    const problem = validateRange({ starts_at: s.toISOString(), ends_at: en.toISOString() });
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const r = await createAppointment({ data: { inquiryId, starts_at: s.toISOString(), ends_at: en.toISOString(), note } });
      if (r.conflicts.length > 0) {
        toast.warning(`Termin angelegt. Achtung: Er überschneidet sich mit ${r.conflicts.length} anderen Termin(en).`);
      } else toast.success("Termin angelegt.");
      setNote("");
      onCreated();
    } catch (err) {
      setError((err as Error).message || "Der Termin konnte nicht gespeichert werden.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="appt-start">Beginn</Label>
          <Input id="appt-start" type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="appt-end">Ende</Label>
          <Input id="appt-end" type="datetime-local" required value={end} onChange={(e) => setEnd(e.target.value)} />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="appt-note">Notiz (optional)</Label>
        <Input id="appt-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" variant="outline" size="sm" disabled={busy}>{busy ? "Wird gespeichert …" : "Termin anlegen"}</Button>
    </form>
  );
}
