import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getMyCompany, type MyCompany } from "@/lib/company.functions";
import { buildEmbedSnippet, buildFormUrl } from "@/lib/embed";
import { deleteService, listServices, saveService, updateCompanySettings } from "@/lib/settings.functions";
import { getWorkspaceSettings, saveWorkspaceSettings } from "@/lib/workspace.functions";

export const Route = createFileRoute("/_authenticated/einstellungen")({
  component: Einstellungen,
});

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} kopiert.`);
  } catch {
    toast.error("Kopieren hat nicht geklappt. Bitte markiere den Text und kopiere ihn von Hand.");
  }
}

function CompanyForm({ company }: { company: MyCompany }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    name: company.name,
    contactEmail: company.contactEmail,
    privacyUrl: company.privacyUrl ?? "",
    imprintUrl: company.imprintUrl ?? "",
    overdueHours: String(company.overdueHours),
  });
  const save = useMutation({
    mutationFn: () => updateCompanySettings({ data: form }),
    onSuccess: async () => {
      toast.success("Einstellungen gespeichert.");
      await qc.invalidateQueries({ queryKey: ["my-company"] });
      await qc.invalidateQueries({ queryKey: ["inbox-counts"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="c-name">Firmenname</Label>
          <Input id="c-name" required maxLength={120} value={form.name} onChange={(e) => set("name")(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="c-mail">E-Mail der Firma</Label>
          <Input id="c-mail" type="email" required value={form.contactEmail} onChange={(e) => set("contactEmail")(e.target.value)} />
          <p className="text-xs text-muted-foreground">Hierhin kommen Hinweise zu neuen Anfragen und Antworten der Kunden.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="c-privacy">Link zur Datenschutzerklärung</Label>
          <Input id="c-privacy" type="url" placeholder="https://" value={form.privacyUrl} onChange={(e) => set("privacyUrl")(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="c-imprint">Link zum Impressum</Label>
          <Input id="c-imprint" type="url" placeholder="https://" value={form.imprintUrl} onChange={(e) => set("imprintUrl")(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="c-overdue">Anfrage gilt als überfällig nach (Stunden)</Label>
          <Input id="c-overdue" inputMode="numeric" value={form.overdueHours} onChange={(e) => set("overdueHours")(e.target.value)} />
        </div>
      </div>
      <Button type="submit" disabled={save.isPending}>{save.isPending ? "Wird gespeichert …" : "Speichern"}</Button>
    </form>
  );
}

function Services() {
  const qc = useQueryClient();
  const services = useQuery({ queryKey: ["services"], queryFn: () => listServices() });
  const [name, setName] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["services"] });
  const add = useMutation({
    mutationFn: () => saveService({ data: { name, active: true } }),
    onSuccess: async () => {
      setName("");
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const toggle = useMutation({
    mutationFn: (s: { id: string; name: string; active: boolean }) => saveService({ data: s }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteService({ data: { id } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Diese Leistungen erscheinen im Anfrage-Formular zur Auswahl. Ohne Eintrag ist das Feld ein freies Textfeld.</p>
      {services.isPending ? (
        <p className="text-sm text-muted-foreground">Wird geladen …</p>
      ) : services.isError ? (
        <p role="alert" className="text-sm text-destructive">Die Leistungen konnten nicht geladen werden.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {services.data.length === 0 && <li className="p-3 text-sm text-muted-foreground">Noch keine Leistungen.</li>}
          {services.data.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="flex-1">{s.name}</span>
              <label className="flex items-center gap-1.5 text-muted-foreground">
                <input type="checkbox" checked={s.active} onChange={(e) => toggle.mutate({ id: s.id, name: s.name, active: e.target.checked })} />
                Im Formular
              </label>
              <Button variant="ghost" size="sm" onClick={() => window.confirm(`„${s.name}“ löschen?`) && remove.mutate(s.id)}>
                Löschen
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (name.trim()) add.mutate();
        }}
      >
        <Label htmlFor="new-service" className="sr-only">Neue Leistung</Label>
        <Input id="new-service" placeholder="Neue Leistung, z. B. Hecke schneiden" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="outline" disabled={add.isPending || !name.trim()}>Hinzufügen</Button>
      </form>
    </div>
  );
}

/** Kommunikation mit Kunden und Werte für die Kapazitätsplanung. */
function WorkspaceForm() {
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ["workspace-settings"], queryFn: () => getWorkspaceSettings() });
  if (settings.isPending) return <p className="text-sm text-muted-foreground">Wird geladen …</p>;
  if (settings.isError) return <p role="alert" className="text-sm text-destructive">Die Einstellungen konnten nicht geladen werden.</p>;
  return (
    <WorkspaceFields
      initial={settings.data}
      onSaved={async () => {
        await Promise.all([qc.invalidateQueries({ queryKey: ["workspace-settings"] }), qc.invalidateQueries({ queryKey: ["capacity"] })]);
      }}
    />
  );
}

function WorkspaceFields({ initial, onSaved }: { initial: { messagingEnabled: boolean; avgOrderHours: number; capacityBufferPct: number }; onSaved: () => Promise<void> }) {
  const [messaging, setMessaging] = useState(initial.messagingEnabled);
  const [hours, setHours] = useState(String(initial.avgOrderHours).replace(".", ","));
  const [buffer, setBuffer] = useState(String(initial.capacityBufferPct));
  const save = useMutation({
    mutationFn: () => saveWorkspaceSettings({ data: { messagingEnabled: messaging, avgOrderHours: hours, capacityBufferPct: buffer } }),
    onSuccess: async () => {
      await onSaved();
      toast.success("Einstellungen gespeichert.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <form
      className="space-y-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--primary)]" checked={messaging} onChange={(e) => setMessaging(e.target.checked)} />
        <span>
          <span className="block font-medium">Kunden aus der App anschreiben</span>
          <span className="block text-muted-foreground">
            Schaltet im Kundenprofil das Formular für Nachrichten ein. Sie gehen per E-Mail an den Kunden, Antworten kommen bei der E-Mail deiner Firma an. Standardmäßig aus.
          </span>
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="w-hours">Standardaufwand je Auftrag (Stunden)</Label>
          <Input id="w-hours" inputMode="decimal" required value={hours} onChange={(e) => setHours(e.target.value)} />
          <p className="text-xs text-muted-foreground">Gilt, wenn bei einem laufenden Auftrag kein Aufwand geschätzt ist. Daraus berechnet die Kapazität, wie viele Aufträge noch passen.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="w-buffer">Puffer (Prozent der Kapazität)</Label>
          <Input id="w-buffer" inputMode="numeric" required value={buffer} onChange={(e) => setBuffer(e.target.value)} />
          <p className="text-xs text-muted-foreground">Dieser Anteil bleibt frei für Unvorhergesehenes (0 bis 50).</p>
        </div>
      </div>
      <Button type="submit" disabled={save.isPending}>{save.isPending ? "Wird gespeichert …" : "Speichern"}</Button>
    </form>
  );
}

function FormLinks({ slug }: { slug: string }) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = buildFormUrl(origin, slug);
  const snippet = buildEmbedSnippet(origin, slug);
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="f-url">Adresse deines Formulars</Label>
        <div className="flex gap-2">
          <Input id="f-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
          <Button type="button" variant="outline" onClick={() => copy(url, "Adresse")}>Kopieren</Button>
          <Button type="button" variant="outline" asChild>
            <a href={url} target="_blank" rel="noopener noreferrer">Öffnen</a>
          </Button>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-embed">Code zum Einbinden in deine Website</Label>
        <textarea
          id="f-embed"
          readOnly
          rows={3}
          value={snippet}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full rounded-md border border-input bg-muted/30 p-2 font-mono text-xs"
        />
        <Button type="button" variant="outline" size="sm" onClick={() => copy(snippet, "Code")}>Code kopieren</Button>
      </div>
    </div>
  );
}

function Einstellungen() {
  const company = useQuery({ queryKey: ["my-company"], queryFn: () => getMyCompany() });
  if (company.isPending) return <p className="text-sm text-muted-foreground">Wird geladen …</p>;
  if (company.isError) return <p role="alert" className="text-sm text-destructive">Die Einstellungen konnten nicht geladen werden. Bitte lade die Seite neu.</p>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-foreground">Einstellungen</h1>
      <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="s-firma">
        <h2 id="s-firma" className="mb-3 text-base font-semibold">Firma</h2>
        <CompanyForm company={company.data} />
      </section>
      <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="s-arbeit">
        <h2 id="s-arbeit" className="mb-3 text-base font-semibold">Kommunikation und Kapazität</h2>
        <WorkspaceForm />
      </section>
      <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="s-leistungen">
        <h2 id="s-leistungen" className="mb-3 text-base font-semibold">Leistungen</h2>
        <Services />
      </section>
      <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="s-formular">
        <h2 id="s-formular" className="mb-3 text-base font-semibold">Anfrage-Formular</h2>
        <FormLinks slug={company.data.slug} />
      </section>
    </div>
  );
}
