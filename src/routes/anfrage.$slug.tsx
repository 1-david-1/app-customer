import { createFileRoute, notFound } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { InquiryPhotoPicker } from "@/components/inquiry-photo-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { INQUIRY_LIMITS } from "@/lib/inquiry-intake";
import { getPublicCompany, submitInquiry } from "@/lib/inquiry-public.functions";

export const Route = createFileRoute("/anfrage/$slug")({
  loader: async ({ params }) => {
    const company = await getPublicCompany({ data: { slug: params.slug } });
    if (!company) throw notFound();
    return company;
  },
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData ? `Anfrage an ${loaderData.name}` : "Anfrage" }, { name: "robots", content: "noindex" }],
  }),
  component: InquiryPage,
  notFoundComponent: () => (
    <main className="mx-auto max-w-xl px-4 py-10 text-center text-muted-foreground">Dieses Formular gibt es nicht.</main>
  ),
});

const SELECT_CLASS =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Öffentliches Anfrage-Formular einer Firma (auch zum Einbetten per iframe). */
function InquiryPage() {
  const company = Route.useLoaderData();
  const { slug } = Route.useParams();
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    serviceName: "",
    description: "",
    addressText: "",
    postalCode: "",
    preferredPeriod: "",
    honeypot: "",
  });
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState(false);

  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await submitInquiry({ data: { slug, form: { ...form, photos } } });
      if (result.ok) {
        setConfirmation(result.confirmation);
        setReference(result.reference);
      }
      else setError(result.message); // Eingaben bleiben stehen
    } catch {
      setError("Die Anfrage konnte nicht gesendet werden. Bitte prüfe deine Verbindung und versuche es noch einmal. Deine Eingaben bleiben erhalten.");
    } finally {
      setBusy(false);
    }
  }

  if (reference) {
    return (
      <main className="mx-auto max-w-xl px-4 py-10">
        <div role="status" className="rounded-lg border border-border bg-card p-6">
          <h1 className="text-xl font-semibold text-foreground">Danke, deine Anfrage ist angekommen</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {company.name} meldet sich bei dir.
            {confirmation
              ? " Du erhältst außerdem eine Bestätigung per E-Mail."
              : " Bitte notiere dir die Referenz, falls du nachfragen möchtest."}
          </p>
          <p className="mt-3 text-sm text-foreground">
            Deine Referenz: <strong>{reference}</strong>
          </p>
        </div>
      </main>
    );
  }

  if (!company.open) {
    return (
      <main className="mx-auto max-w-xl px-4 py-10">
        <div role="status" className="rounded-lg border border-border bg-card p-6">
          <h1 className="text-xl font-semibold text-foreground">{company.name}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Dieses Formular nimmt gerade keine Anfragen an. Bitte wende dich direkt an die Firma.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-6">
      <form onSubmit={onSubmit} className="space-y-4 rounded-lg border border-border bg-card p-5">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Anfrage an {company.name}</h1>
          <p className="text-sm text-muted-foreground">Beschreibe kurz, was gemacht werden soll. Felder mit * sind nötig.</p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="name">Name *</Label>
          <Input id="name" required maxLength={INQUIRY_LIMITS.name} autoComplete="name" value={form.name} onChange={(e) => set("name")(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="email">E-Mail *</Label>
            <Input id="email" type="email" required autoComplete="email" value={form.email} onChange={(e) => set("email")(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="phone">Telefon</Label>
            <Input id="phone" type="tel" maxLength={INQUIRY_LIMITS.phone} autoComplete="tel" value={form.phone} onChange={(e) => set("phone")(e.target.value)} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="service">Gewünschte Leistung</Label>
          {company.services.length > 0 ? (
            <select id="service" className={SELECT_CLASS} value={form.serviceName} onChange={(e) => set("serviceName")(e.target.value)}>
              <option value="">Bitte wählen</option>
              {company.services.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
              <option value="Sonstiges">Sonstiges</option>
            </select>
          ) : (
            <Input id="service" maxLength={INQUIRY_LIMITS.serviceName} value={form.serviceName} onChange={(e) => set("serviceName")(e.target.value)} />
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="description">Beschreibung *</Label>
          <Textarea id="description" required rows={5} maxLength={INQUIRY_LIMITS.description} value={form.description} onChange={(e) => set("description")(e.target.value)} />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="address">Adresse des Einsatzortes</Label>
            <Input id="address" maxLength={INQUIRY_LIMITS.addressText} autoComplete="street-address" value={form.addressText} onChange={(e) => set("addressText")(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="plz">PLZ</Label>
            <Input id="plz" inputMode="numeric" maxLength={5} autoComplete="postal-code" value={form.postalCode} onChange={(e) => set("postalCode")(e.target.value)} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="period">Wunschzeitraum</Label>
          <Input id="period" maxLength={INQUIRY_LIMITS.preferredPeriod} placeholder="z. B. im Mai, vormittags" value={form.preferredPeriod} onChange={(e) => set("preferredPeriod")(e.target.value)} />
        </div>

        <div className="space-y-1.5">
          <Label>Fotos (optional, bis zu {INQUIRY_LIMITS.photos})</Label>
          <InquiryPhotoPicker photos={photos} onChange={setPhotos} disabled={busy} />
        </div>

        {/* Lockfeld gegen Bots: für Menschen unsichtbar und nicht erreichbar */}
        <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", height: 0, overflow: "hidden" }}>
          <label>
            Bitte leer lassen
            <input name="website" tabIndex={-1} autoComplete="off" value={form.honeypot} onChange={(e) => set("honeypot")(e.target.value)} />
          </label>
        </div>

        {error && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Wird gesendet …" : "Anfrage senden"}
        </Button>

        <p className="text-xs text-muted-foreground">
          Mit dem Absenden stimmst du zu, dass {company.name} deine Angaben zur Bearbeitung deiner Anfrage verarbeitet.{" "}
          {company.privacyUrl ? (
            <a className="underline" href={company.privacyUrl} target="_blank" rel="noopener noreferrer">
              Datenschutzerklärung
            </a>
          ) : (
            "Die Datenschutzerklärung erhältst du bei der Firma."
          )}
          {company.imprintUrl && (
            <>
              {" · "}
              <a className="underline" href={company.imprintUrl} target="_blank" rel="noopener noreferrer">
                Impressum
              </a>
            </>
          )}
        </p>
      </form>
    </main>
  );
}
