import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createManualInquiry } from "@/lib/inquiry-detail.functions";
import { INQUIRY_LIMITS } from "@/lib/inquiry-intake";

export const Route = createFileRoute("/_authenticated/anfragen/neu")({
  component: AnfrageNeu,
});

/** Anfrage von Hand erfassen, z. B. nach einem Anruf oder einer WhatsApp-Nachricht. */
function AnfrageNeu() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    serviceName: "",
    description: "",
    addressText: "",
    postalCode: "",
    preferredPeriod: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await createManualInquiry({ data: form });
      if (r.ok) {
        toast.success(`Anfrage ${r.reference} gespeichert.`);
        await navigate({ to: "/anfragen/$id", params: { id: r.inquiryId } });
      } else setError(r.message);
    } catch {
      setError("Die Anfrage konnte nicht gespeichert werden. Bitte versuche es noch einmal. Deine Eingaben bleiben erhalten.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-baseline gap-3">
        <Link to="/posteingang" search={{ bucket: "open" }} className="text-sm text-muted-foreground underline">← Posteingang</Link>
        <h1 className="text-2xl font-semibold text-foreground">Anfrage erfassen</h1>
      </div>
      <form onSubmit={onSubmit} className="space-y-4 rounded-lg border border-border bg-card p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="name">Name *</Label>
            <Input id="name" required maxLength={INQUIRY_LIMITS.name} value={form.name} onChange={(e) => set("name")(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">E-Mail *</Label>
            <Input id="email" type="email" required value={form.email} onChange={(e) => set("email")(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="phone">Telefon</Label>
            <Input id="phone" type="tel" maxLength={INQUIRY_LIMITS.phone} value={form.phone} onChange={(e) => set("phone")(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="service">Leistung</Label>
            <Input id="service" maxLength={INQUIRY_LIMITS.serviceName} value={form.serviceName} onChange={(e) => set("serviceName")(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="description">Beschreibung *</Label>
          <Textarea id="description" required rows={5} maxLength={INQUIRY_LIMITS.description} value={form.description} onChange={(e) => set("description")(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="address">Adresse</Label>
            <Input id="address" maxLength={INQUIRY_LIMITS.addressText} value={form.addressText} onChange={(e) => set("addressText")(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="plz">PLZ</Label>
            <Input id="plz" inputMode="numeric" maxLength={5} value={form.postalCode} onChange={(e) => set("postalCode")(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="period">Wunschzeitraum</Label>
          <Input id="period" maxLength={INQUIRY_LIMITS.preferredPeriod} value={form.preferredPeriod} onChange={(e) => set("preferredPeriod")(e.target.value)} />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <p className="text-xs text-muted-foreground">Es wird keine E-Mail an den Kunden gesendet. Du kannst danach auf der Anfrage antworten.</p>
        <Button type="submit" disabled={busy}>{busy ? "Wird gespeichert …" : "Anfrage speichern"}</Button>
      </form>
    </div>
  );
}
