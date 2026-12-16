import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AppointmentForm } from "@/components/appointments/appointment-form";
import { deleteAppointment } from "@/lib/appointments.functions";
import { formatBerlinDateTime, formatBerlinTime } from "@/lib/berlin-time";
import {
  acceptInquiry,
  archiveInquiry,
  purgeInquiry,
  restoreInquiry,
  setInquiryStatus,
  trashInquiry,
} from "@/lib/inquiries.functions";
import { setEstimatedHours } from "@/lib/capacity.functions";
import { addCustomerReply, addNote, getInquiry, sendReply } from "@/lib/inquiry-detail.functions";
import { describeEvent } from "@/lib/inquiry-detail";
import { NEXT_STEP_DE, STATUS_LABEL_DE, canTransition } from "@/lib/inquiry-status";
import { INQUIRY_STATUSES, type InquiryStatus } from "@/lib/inquiry-types";

export const Route = createFileRoute("/_authenticated/anfragen/$id")({
  component: AnfrageDetail,
});

const SELECT_CLASS =
  "h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap text-sm text-foreground">{value}</dd>
    </div>
  );
}

function AnfrageDetail() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ["inquiry", id], queryFn: () => getInquiry({ data: { id } }) });
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [note, setNote] = useState("");
  const [customerReply, setCustomerReply] = useState("");

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["inquiry", id] }),
      qc.invalidateQueries({ queryKey: ["inquiries"] }),
      qc.invalidateQueries({ queryKey: ["inbox-counts"] }),
    ]);
  };
  const run = (fn: () => Promise<unknown>, success: string, then?: () => void) =>
    fn().then(
      async () => {
        toast.success(success);
        await refresh();
        then?.();
      },
      (e: Error) => toast.error(e.message || "Das hat nicht geklappt."),
    );

  const status = useMutation({
    mutationFn: (s: InquiryStatus) => setInquiryStatus({ data: { id, status: s } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const reply = useMutation({
    mutationFn: () => sendReply({ data: { inquiryId: id, subject, body } }),
    onSuccess: async (r) => {
      if (r.delivery === "sent") toast.success("Antwort gesendet.");
      else if (r.delivery === "failed") toast.error("Der Versand ist fehlgeschlagen. Bitte prüfe die E-Mail-Einstellungen des Servers.");
      else toast.message("Antwort ist eingereiht. Der Versand wird automatisch wiederholt.");
      setBody("");
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const customerReplyMutation = useMutation({
    mutationFn: () => addCustomerReply({ data: { inquiryId: id, text: customerReply } }),
    onSuccess: async () => {
      toast.success("Antwort des Kunden eingetragen.");
      setCustomerReply("");
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const addNoteMutation = useMutation({
    mutationFn: () => addNote({ data: { inquiryId: id, text: note } }),
    onSuccess: async () => {
      setNote("");
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (detail.isPending) return <p className="text-sm text-muted-foreground">Wird geladen …</p>;
  if (detail.isError)
    return (
      <p role="alert" className="text-sm text-destructive">
        Die Anfrage wurde nicht gefunden. <Link to="/posteingang" search={{ bucket: "open" }} className="underline">Zurück zum Posteingang</Link>
      </p>
    );

  const { inquiry, customer, events, photos, otherInquiries, duplicateOf, appointments } = detail.data;
  const inTrash = !!inquiry.deleted_at;
  const archived = !!inquiry.archived_at;
  const subjectValue = subject || `Ihre Anfrage ${inquiry.reference}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/posteingang" search={{ bucket: "open" }} className="text-sm text-muted-foreground underline">
          ← Posteingang
        </Link>
        <h1 className="text-2xl font-semibold text-foreground">Anfrage {inquiry.reference}</h1>
        <Badge variant={inquiry.status === "new" ? "default" : "secondary"}>{STATUS_LABEL_DE[inquiry.status]}</Badge>
        {inTrash && <Badge variant="destructive">Im Papierkorb</Badge>}
        {archived && !inTrash && <Badge variant="outline">Archiviert</Badge>}
      </div>

      {inquiry.review_state === "needs_review" && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-500/50 bg-amber-50 p-3 text-sm text-amber-900">
          <span>Diese Anfrage wurde automatisch zur Prüfung markiert, ist aber gespeichert.</span>
          <Button size="sm" variant="outline" onClick={() => run(() => acceptInquiry({ data: { id } }), "Als echte Anfrage übernommen.")}>
            Als echte Anfrage übernehmen
          </Button>
        </div>
      )}
      {duplicateOf && (
        <p className="rounded-md border border-border bg-muted p-3 text-sm text-foreground">
          Mögliche Doppelte: gleiche Person wie bei{" "}
          <Link to="/anfragen/$id" params={{ id: duplicateOf.id }} className="underline">
            Anfrage {duplicateOf.reference}
          </Link>
          . Beide Anfragen bleiben bestehen.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="sec-anfrage">
            <h2 id="sec-anfrage" className="mb-3 text-base font-semibold">Anfrage</h2>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Field label="Leistung" value={inquiry.service_name} />
              <Field label="Eingegangen" value={formatBerlinDateTime(inquiry.created_at)} />
              <Field label="Adresse" value={[inquiry.address_text, inquiry.postal_code].filter(Boolean).join(", ")} />
              <Field label="Wunschzeitraum" value={inquiry.preferred_period} />
              <Field label="Quelle" value={inquiry.source === "manual" ? "Von Hand erfasst" : "Formular"} />
              <div className="sm:col-span-2">
                <Field label="Beschreibung" value={inquiry.description} />
              </div>
            </dl>
            {photos.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {photos.map((p) => (
                  <a key={p.path} href={p.url} target="_blank" rel="noopener noreferrer">
                    <img src={p.url} alt="Foto zur Anfrage" className="h-24 w-24 rounded-md border border-border object-cover" />
                  </a>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="sec-termine">
            <h2 id="sec-termine" className="mb-3 text-base font-semibold">Termine</h2>
            {appointments.length > 0 && (
              <ul className="mb-4 divide-y divide-border rounded-md border border-border">
                {appointments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-x-4 px-3 py-2 text-sm">
                    <span className="font-medium">
                      {formatBerlinDateTime(a.starts_at)} – {formatBerlinTime(a.ends_at)}
                    </span>
                    <span className="min-w-0 flex-1 text-muted-foreground">{a.note}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        window.confirm("Diesen Termin löschen?") &&
                        run(() => deleteAppointment({ data: { id: a.id } }), "Termin gelöscht.")
                      }
                    >
                      Löschen
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {!inTrash && <AppointmentForm inquiryId={id} onCreated={() => void refresh()} />}
          </section>

          <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="sec-antwort">
            <h2 id="sec-antwort" className="mb-3 text-base font-semibold">Antwort an den Kunden</h2>
            <form
              className="space-y-3"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                reply.mutate();
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="subject">Betreff</Label>
                <Input id="subject" value={subjectValue} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="body">Nachricht</Label>
                <Textarea id="body" rows={6} value={body} onChange={(e) => setBody(e.target.value)} maxLength={10000} required />
              </div>
              <p className="text-xs text-muted-foreground">
                Die E-Mail geht an {customer?.email ?? "den Kunden"}. Antworten des Kunden kommen an die E-Mail-Adresse deiner Firma, nicht in diese App.
              </p>
              <Button type="submit" disabled={reply.isPending || !body.trim()}>
                {reply.isPending ? "Wird gesendet …" : "Antwort senden"}
              </Button>
            </form>
          </section>

          <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="sec-verlauf">
            <h2 id="sec-verlauf" className="mb-3 text-base font-semibold">Verlauf</h2>
            <ol className="space-y-2">
              {events.map((ev) => (
                <li key={ev.id} className="flex gap-3 text-sm">
                  <time className="w-36 shrink-0 text-muted-foreground">{formatBerlinDateTime(ev.created_at)}</time>
                  <span className="whitespace-pre-wrap text-foreground">{describeEvent(ev.type, ev.payload ?? {})}</span>
                </li>
              ))}
            </ol>
            <form
              className="mt-4 space-y-2 border-t border-border pt-4"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                addNoteMutation.mutate();
              }}
            >
              <Label htmlFor="note">Interne Notiz (der Kunde sieht sie nicht)</Label>
              <Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={5000} />
              <Button type="submit" variant="outline" size="sm" disabled={addNoteMutation.isPending || !note.trim()}>
                Notiz speichern
              </Button>
            </form>
            <details className="mt-4 border-t border-border pt-4">
              <summary className="cursor-pointer text-sm text-muted-foreground">Antwort des Kunden eintragen</summary>
              <form
                className="mt-3 space-y-2"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  customerReplyMutation.mutate();
                }}
              >
                <p className="text-xs text-muted-foreground">
                  Antworten des Kunden kommen per E-Mail bei deiner Firma an. Hier kannst du sie in den Verlauf übernehmen.
                </p>
                <Label htmlFor="customer-reply" className="sr-only">Antwort des Kunden</Label>
                <Textarea id="customer-reply" rows={3} value={customerReply} onChange={(e) => setCustomerReply(e.target.value)} maxLength={5000} />
                <Button type="submit" variant="outline" size="sm" disabled={customerReplyMutation.isPending || !customerReply.trim()}>
                  In den Verlauf eintragen
                </Button>
              </form>
            </details>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="sec-status">
            <h2 id="sec-status" className="mb-3 text-base font-semibold">Status</h2>
            <label htmlFor="status" className="sr-only">Status ändern</label>
            <select
              id="status"
              className={`${SELECT_CLASS} w-full`}
              value={inquiry.status}
              disabled={status.isPending || inTrash}
              onChange={(e) => status.mutate(e.target.value as InquiryStatus)}
            >
              {INQUIRY_STATUSES.map((s) => (
                <option key={s} value={s} disabled={s !== inquiry.status && !canTransition(inquiry.status, s)}>
                  {STATUS_LABEL_DE[s]}
                </option>
              ))}
            </select>
            <p className="mt-2 text-sm text-muted-foreground">{NEXT_STEP_DE[inquiry.status]}</p>
          </section>

          <EstimateSection key={`${inquiry.id}-${inquiry.estimated_hours}`} inquiryId={inquiry.id} value={inquiry.estimated_hours} disabled={inTrash} onSaved={refresh} />

          <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="sec-kunde">
            <h2 id="sec-kunde" className="mb-3 text-base font-semibold">Kunde</h2>
            {customer ? (
              <dl className="space-y-2">
                <Field label="Name" value={customer.name} />
                <div>
                  <dt className="text-xs text-muted-foreground">E-Mail</dt>
                  <dd className="text-sm"><a className="underline" href={`mailto:${customer.email}`}>{customer.email}</a></dd>
                </div>
                {customer.phone && (
                  <div>
                    <dt className="text-xs text-muted-foreground">Telefon</dt>
                    <dd className="text-sm"><a className="underline" href={`tel:${customer.phone}`}>{customer.phone}</a></dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">Keine Kundendaten.</p>
            )}
            {otherInquiries.length > 0 && (
              <div className="mt-3 border-t border-border pt-3">
                <p className="mb-1 text-xs text-muted-foreground">Weitere Anfragen dieses Kunden</p>
                <ul className="space-y-1 text-sm">
                  {otherInquiries.map((o) => (
                    <li key={o.id}>
                      <Link to="/anfragen/$id" params={{ id: o.id }} className="underline">{o.reference}</Link>{" "}
                      <span className="text-muted-foreground">· {STATUS_LABEL_DE[o.status]}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="sec-aktionen">
            <h2 id="sec-aktionen" className="mb-3 text-base font-semibold">Aufräumen</h2>
            <div className="flex flex-col gap-2">
              {inTrash ? (
                <>
                  <Button variant="outline" onClick={() => run(() => restoreInquiry({ data: { id } }), "Wiederhergestellt.")}>
                    Wiederherstellen
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => {
                      if (window.confirm("Diese Anfrage endgültig löschen? Das kann nicht rückgängig gemacht werden.")) {
                        void run(() => purgeInquiry({ data: { id } }), "Endgültig gelöscht.", () =>
                          navigate({ to: "/posteingang", search: { bucket: "trash" } }),
                        );
                      }
                    }}
                  >
                    Endgültig löschen
                  </Button>
                </>
              ) : (
                <>
                  {archived ? (
                    <Button variant="outline" onClick={() => run(() => restoreInquiry({ data: { id } }), "Aus dem Archiv geholt.")}>
                      Aus dem Archiv holen
                    </Button>
                  ) : (
                    <Button variant="outline" onClick={() => run(() => archiveInquiry({ data: { id } }), "Archiviert.")}>
                      Archivieren
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => run(() => trashInquiry({ data: { id } }), "In den Papierkorb verschoben.")}>
                    In den Papierkorb
                  </Button>
                </>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

/** Geschätzter Aufwand in Stunden: Grundlage der Kapazitätsplanung. Leer = Standardaufwand der Firma. */
function EstimateSection({ inquiryId, value, disabled, onSaved }: { inquiryId: string; value: number | null; disabled: boolean; onSaved: () => Promise<unknown> | void }) {
  const qc = useQueryClient();
  const initial = value === null ? "" : String(value).replace(".", ",");
  const [text, setText] = useState(initial);
  const save = useMutation({
    mutationFn: () => setEstimatedHours({ data: { inquiryId, hours: text } }),
    onSuccess: async () => {
      await Promise.all([onSaved(), qc.invalidateQueries({ queryKey: ["capacity"] }), qc.invalidateQueries({ queryKey: ["committed-orders"] })]);
      toast.success("Aufwand gespeichert.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="sec-aufwand">
      <h2 id="sec-aufwand" className="mb-3 text-base font-semibold">Geschätzter Aufwand</h2>
      <form
        className="flex items-center gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Label htmlFor="estimate" className="sr-only">Geschätzter Aufwand in Stunden</Label>
        <Input id="estimate" inputMode="decimal" className="w-24 text-right" placeholder="Std." disabled={disabled} value={text} onChange={(e) => setText(e.target.value)} />
        <span className="text-sm text-muted-foreground">Std.</span>
        <Button type="submit" size="sm" variant="outline" disabled={disabled || save.isPending || text.trim() === initial}>Speichern</Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">Fließt in die <Link to="/kapazitaet" className="underline">Kapazität</Link> ein, sobald der Auftrag angenommen ist.</p>
    </section>
  );
}
