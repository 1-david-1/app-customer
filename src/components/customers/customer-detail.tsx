import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Trash2, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatBerlinDate } from "@/lib/berlin-time";
import { listCategories } from "@/lib/categories.functions";
import {
  deleteCustomer,
  deleteCustomerImage,
  getCustomer,
  setCustomerCategories,
  updateCustomer,
  updateCustomerImageCaption,
  uploadCustomerImage,
  type CustomerDetail,
} from "@/lib/customers.functions";
import { MAX_CUSTOMER_IMAGES } from "@/lib/customers";
import { IMAGE_ACCEPT, prepareImageForUpload } from "@/lib/image-upload";
import { STATUS_LABEL_DE } from "@/lib/inquiry-status";
import { sendCustomerMessage } from "@/lib/messages.functions";
import { getWorkspaceSettings } from "@/lib/workspace.functions";
import { CategoryChip } from "./category-chip";

function toDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Das Bild konnte nicht gelesen werden."));
    reader.readAsDataURL(file);
  });
}

const DELIVERY_DE = { sent: "Gesendet", queued: "Wird gesendet", failed: "Nicht zugestellt" } as const;

/**
 * Profil eines Kunden: Kontakt, Kategorien, Beschreibung der gewünschten Arbeit, Referenzbilder, Anfragen
 * und (wenn die Firma es eingeschaltet hat) Nachrichten an den Kunden. Wird rechts im Panel (große Bildschirme)
 * oder als Overlay (kleine Bildschirme) angezeigt. `onClose` schließt beides.
 */
export function CustomerDetailView({ customerId, onClose, onDeleted }: { customerId: string; onClose: () => void; onDeleted: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ["customer", customerId], queryFn: () => getCustomer({ data: { id: customerId } }) });
  const refresh = async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ["customer", customerId] }), qc.invalidateQueries({ queryKey: ["customers"] })]);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold text-foreground">{detail.data?.customer.name ?? "Kunde"}</h2>
          {detail.data && <p className="truncate text-sm text-muted-foreground">Kunde seit {formatBerlinDate(detail.data.customer.created_at)}</p>}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onClose} aria-label="Kundendetails schließen">
          <X className="mr-1 h-4 w-4" aria-hidden /> Schließen
        </Button>
      </div>
      <div className="flex-1 space-y-6 overflow-y-auto p-4">
        {detail.isPending ? (
          <p className="text-sm text-muted-foreground">Wird geladen …</p>
        ) : detail.isError ? (
          <p role="alert" className="text-sm text-destructive">Der Kunde konnte nicht geladen werden.</p>
        ) : (
          <>
            <ContactSection data={detail.data} onChanged={refresh} onDeleted={onDeleted} />
            <CategorySection data={detail.data} onChanged={refresh} />
            <WorkSection data={detail.data} onChanged={refresh} />
            <ImageSection data={detail.data} onChanged={refresh} />
            <InquirySection data={detail.data} />
            <MessageSection data={detail.data} onChanged={refresh} />
          </>
        )}
      </div>
    </div>
  );
}

const sectionTitle = "mb-2 text-sm font-semibold text-foreground";

function ContactSection({ data, onChanged, onDeleted }: { data: CustomerDetail; onChanged: () => Promise<void>; onDeleted: () => void }) {
  const c = data.customer;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name);
  const [email, setEmail] = useState(c.email);
  const [phone, setPhone] = useState(c.phone ?? "");
  const save = useMutation({
    mutationFn: () => updateCustomer({ data: { id: c.id, name, email, phone, workDescription: c.work_description ?? "" } }),
    onSuccess: async () => {
      setEditing(false);
      await onChanged();
      toast.success("Gespeichert.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => deleteCustomer({ data: { id: c.id } }),
    onSuccess: () => {
      toast.success("Kunde gelöscht.");
      onDeleted();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!editing) {
    return (
      <section aria-label="Kontakt">
        <dl className="space-y-1 text-sm">
          <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">E-Mail</dt><dd className="min-w-0 break-words"><a className="underline" href={`mailto:${c.email}`}>{c.email}</a></dd></div>
          <div className="flex gap-2"><dt className="w-16 shrink-0 text-muted-foreground">Telefon</dt><dd>{c.phone ? <a className="underline" href={`tel:${c.phone}`}>{c.phone}</a> : "–"}</dd></div>
        </dl>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => { setName(c.name); setEmail(c.email); setPhone(c.phone ?? ""); setEditing(true); }}>Kontakt bearbeiten</Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive"
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(`Kunde „${c.name}“ wirklich löschen? Das geht nur, wenn es keine Anfragen gibt. Referenzbilder werden mit gelöscht.`)) remove.mutate();
            }}
          >
            Kunde löschen
          </Button>
        </div>
      </section>
    );
  }
  return (
    <form
      aria-label="Kontakt bearbeiten"
      className="space-y-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="cd-name">Name</Label>
        <Input id="cd-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="cd-mail">E-Mail</Label>
        <Input id="cd-mail" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="cd-phone">Telefon</Label>
        <Input id="cd-phone" type="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>Speichern</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Abbrechen</Button>
      </div>
    </form>
  );
}

function CategorySection({ data, onChanged }: { data: CustomerDetail; onChanged: () => Promise<void> }) {
  const all = useQuery({ queryKey: ["categories"], queryFn: () => listCategories() });
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>(data.categories.map((c) => c.id));
  const save = useMutation({
    mutationFn: () => setCustomerCategories({ data: { customerId: data.customer.id, categoryIds: selected } }),
    onSuccess: async () => {
      setEditing(false);
      await onChanged();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <section aria-label="Kategorien">
      <h3 className={sectionTitle}>Kategorien</h3>
      {!editing ? (
        <div className="flex flex-wrap items-center gap-2">
          {data.categories.length === 0 && <span className="text-sm text-muted-foreground">Keine Kategorie zugeordnet.</span>}
          {data.categories.map((c) => (
            <CategoryChip key={c.id} name={c.name} color={c.color} />
          ))}
          <Button size="sm" variant="ghost" onClick={() => { setSelected(data.categories.map((c) => c.id)); setEditing(true); }}>Ändern</Button>
        </div>
      ) : (
        <div className="space-y-2">
          {all.isPending ? (
            <p className="text-sm text-muted-foreground">Wird geladen …</p>
          ) : all.data && all.data.length > 0 ? (
            <ul className="space-y-1">
              {all.data.map((c) => (
                <li key={c.id}>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--primary)]"
                      checked={selected.includes(c.id)}
                      onChange={(e) => setSelected((s) => (e.target.checked ? [...s, c.id] : s.filter((x) => x !== c.id)))}
                    />
                    <CategoryChip name={c.name} color={c.color} />
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Noch keine Kategorien angelegt. Lege sie über „Kategorien“ oben auf der Seite an.</p>
          )}
          <div className="flex gap-2">
            <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>Speichern</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Abbrechen</Button>
          </div>
        </div>
      )}
    </section>
  );
}

function WorkSection({ data, onChanged }: { data: CustomerDetail; onChanged: () => Promise<void> }) {
  const c = data.customer;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(c.work_description ?? "");
  const save = useMutation({
    mutationFn: () => updateCustomer({ data: { id: c.id, name: c.name, email: c.email, phone: c.phone ?? "", workDescription: text } }),
    onSuccess: async () => {
      setEditing(false);
      await onChanged();
      toast.success("Gespeichert.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <section aria-label="Gewünschte Arbeit">
      <h3 className={sectionTitle}>Gewünschte Arbeit</h3>
      {!editing ? (
        <>
          <p className="whitespace-pre-wrap break-words text-sm text-foreground">{c.work_description || <span className="text-muted-foreground">Noch keine Beschreibung.</span>}</p>
          <Button size="sm" variant="ghost" className="mt-1" onClick={() => { setText(c.work_description ?? ""); setEditing(true); }}>Beschreibung bearbeiten</Button>
        </>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="cd-work" className="sr-only">Beschreibung der gewünschten Arbeit</Label>
          <Textarea id="cd-work" rows={5} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Was soll gemacht werden? Maße, Wünsche, Besonderheiten …" />
          <div className="flex gap-2">
            <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>Speichern</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Abbrechen</Button>
          </div>
        </div>
      )}
    </section>
  );
}

function ImageSection({ data, onChanged }: { data: CustomerDetail; onChanged: () => Promise<void> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => deleteCustomerImage({ data: { id } }),
    onSuccess: onChanged,
    onError: (e: Error) => toast.error(e.message),
  });

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    setProblem(null);
    let count = data.images.length;
    try {
      for (const file of Array.from(files)) {
        if (count >= MAX_CUSTOMER_IMAGES) {
          setProblem(`Pro Kunde sind höchstens ${MAX_CUSTOMER_IMAGES} Bilder möglich.`);
          break;
        }
        try {
          const prepared = await prepareImageForUpload(file, { maxBytes: 15 * 1024 * 1024, maxDimension: 2000, quality: 0.85, minDimension: 50 });
          await uploadCustomerImage({ data: { customerId: data.customer.id, dataUrl: await toDataUrl(prepared), caption: "" } });
          count++;
        } catch (e) {
          setProblem(e instanceof Error ? e.message : "Das Bild konnte nicht hochgeladen werden.");
        }
      }
      await onChanged();
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <section aria-label="Referenzbilder">
      <h3 className={sectionTitle}>Bilder: So soll es aussehen</h3>
      {data.images.length === 0 && <p className="mb-2 text-sm text-muted-foreground">Noch keine Bilder. Lade Fotos oder Vorlagen hoch, die zeigen, wie der Auftrag aussehen soll.</p>}
      <ul className="grid grid-cols-2 gap-3">
        {data.images.map((img) => (
          <li key={img.id} className="space-y-1.5">
            <a href={img.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-md border border-border">
              <img src={img.url} alt={img.caption || "Referenzbild"} loading="lazy" className="aspect-[4/3] w-full object-cover" />
            </a>
            <CaptionEditor id={img.id} caption={img.caption} onSaved={onChanged} />
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-destructive"
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm("Dieses Bild löschen?")) remove.mutate(img.id);
              }}
            >
              <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden /> Löschen
            </Button>
          </li>
        ))}
      </ul>
      <input ref={inputRef} type="file" accept={IMAGE_ACCEPT} multiple className="sr-only" id="cd-image-input" onChange={(e) => void onFiles(e.target.files)} />
      <Button type="button" size="sm" variant="outline" className="mt-3" disabled={busy || data.images.length >= MAX_CUSTOMER_IMAGES} onClick={() => inputRef.current?.click()}>
        <ImagePlus className="mr-1 h-4 w-4" aria-hidden /> {busy ? "Wird hochgeladen …" : "Bilder hinzufügen"}
      </Button>
      {problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
    </section>
  );
}

/** Beschreibung zu einem Bild; wird beim Verlassen des Feldes gespeichert. */
function CaptionEditor({ id, caption, onSaved }: { id: string; caption: string | null; onSaved: () => Promise<void> }) {
  const [value, setValue] = useState(caption ?? "");
  const save = useMutation({
    mutationFn: () => updateCustomerImageCaption({ data: { id, caption: value } }),
    onSuccess: onSaved,
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <>
      <Label htmlFor={`cap-${id}`} className="sr-only">Beschreibung zum Bild</Label>
      <Input
        id={`cap-${id}`}
        className="h-8 text-xs"
        maxLength={500}
        placeholder="Beschreibung zum Bild"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          if (value.trim() !== (caption ?? "")) save.mutate();
        }}
      />
    </>
  );
}

function InquirySection({ data }: { data: CustomerDetail }) {
  return (
    <section aria-label="Anfragen">
      <h3 className={sectionTitle}>Anfragen ({data.inquiries.length})</h3>
      {data.inquiries.length === 0 ? (
        <p className="text-sm text-muted-foreground">Keine Anfragen.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {data.inquiries.map((i) => (
            <li key={i.id} className="space-y-0.5 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-3">
                <Link to="/anfragen/$id" params={{ id: i.id }} className="font-medium underline">{i.reference}</Link>
                <span className="text-muted-foreground">{STATUS_LABEL_DE[i.status]}</span>
                <span className="text-muted-foreground">{formatBerlinDate(i.created_at)}</span>
              </div>
              <p className="line-clamp-2 text-muted-foreground">{i.description}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MessageSection({ data, onChanged }: { data: CustomerDetail; onChanged: () => Promise<void> }) {
  const settings = useQuery({ queryKey: ["workspace-settings"], queryFn: () => getWorkspaceSettings() });
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const send = useMutation({
    mutationFn: () => sendCustomerMessage({ data: { customerId: data.customer.id, subject, body } }),
    onSuccess: async (r) => {
      setSubject("");
      setBody("");
      await onChanged();
      if (r.delivery === "sent") toast.success("Nachricht gesendet.");
      else if (r.delivery === "queued") toast.message("Die Nachricht wird gleich gesendet.");
      else toast.error("Die Nachricht konnte nicht zugestellt werden. Es wird weiter versucht.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <section aria-label="Kunden kontaktieren">
      <h3 className={sectionTitle}>Kunden kontaktieren</h3>
      {settings.isPending ? (
        <p className="text-sm text-muted-foreground">Wird geladen …</p>
      ) : !settings.data?.messagingEnabled ? (
        <p className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
          Diese Funktion ist ausgeschaltet. In den <Link to="/einstellungen" className="underline">Einstellungen</Link> kannst du sie einschalten, wenn du Kunden aus der App anschreiben möchtest.
        </p>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <p className="text-xs text-muted-foreground">Die Nachricht geht per E-Mail an {data.customer.email}. Antworten kommen bei deiner Firmen-E-Mail an.</p>
          <div className="space-y-1.5">
            <Label htmlFor="cm-subject">Betreff</Label>
            <Input id="cm-subject" required maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cm-body">Nachricht</Label>
            <Textarea id="cm-body" required rows={5} maxLength={10000} value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <Button type="submit" size="sm" disabled={send.isPending}>{send.isPending ? "Wird gesendet …" : "Nachricht senden"}</Button>
        </form>
      )}
      {data.messages.length > 0 && (
        <ul className="mt-3 divide-y divide-border rounded-md border border-border">
          {data.messages.map((m) => (
            <li key={m.id} className="space-y-0.5 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-3">
                <span className="font-medium">{m.subject}</span>
                <span className="text-muted-foreground">{formatBerlinDate(m.created_at)}</span>
                <span className={m.delivery === "failed" ? "text-destructive" : "text-muted-foreground"}>{DELIVERY_DE[m.delivery]}</span>
              </div>
              <p className="line-clamp-3 whitespace-pre-wrap text-muted-foreground">{m.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
