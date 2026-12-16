import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBerlinDate } from "@/lib/berlin-time";
import { buildFormUrl } from "@/lib/embed";
import {
  createCompany,
  listCompanies,
  sendPasswordResetLink,
  setCompanyStatus,
  updateCompany,
  type OperatorCompany,
} from "@/lib/operator.functions";
import { generatePassword, passwordProblem } from "@/lib/password";

export const Route = createFileRoute("/_authenticated/operator")({
  beforeLoad: ({ context }) => {
    if (!context.isOperator) throw redirect({ to: "/dashboard" });
  },
  component: AdminBereich,
});

type Credentials = { company: string; email: string; password: string };

/**
 * Admin-Bereich: Firmen anlegen, bearbeiten und sperren. Zeigt nur Firmen-Datensätze.
 * Kunden, Mitarbeiter, Aufträge und Finanzen einer Firma sind hier nicht sichtbar und nicht erreichbar.
 */
function AdminBereich() {
  const qc = useQueryClient();
  const companies = useQuery({ queryKey: ["operator-companies"], queryFn: () => listCompanies() });
  const refresh = () => qc.invalidateQueries({ queryKey: ["operator-companies"] });

  const [name, setName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [contactPerson, setContactPerson] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => createCompany({ data: { name, adminEmail, password, contactPerson, contactPhone } }),
    onSuccess: async () => {
      // Einmalige Anzeige zum Weitergeben. Das Passwort wird nirgends gespeichert und ist danach nicht mehr abrufbar.
      setCredentials({ company: name.trim(), email: adminEmail.trim(), password });
      setName("");
      setAdminEmail("");
      setPassword("");
      setShowPassword(false);
      setContactPerson("");
      setContactPhone("");
      await refresh();
    },
    onError: (e: Error) => setFormError(e.message),
  });
  const setStatus = useMutation({
    mutationFn: (v: { companyId: string; status: "active" | "suspended" }) => setCompanyStatus({ data: v }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const resetLink = useMutation({
    mutationFn: (companyId: string) => sendPasswordResetLink({ data: { companyId } }),
    onSuccess: () => toast.success("Die E-Mail mit dem Link zum Zurücksetzen wurde an die Firma gesendet."),
    onError: (e: Error) => toast.error(e.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setCredentials(null);
    const problem = passwordProblem(password);
    if (problem) return setFormError(problem);
    create.mutate();
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Admin</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Hier legst du Firmen an und verwaltest sie. Du siehst nur Firmen-Datensätze, nie die Kunden, Mitarbeiter, Aufträge oder Finanzen einer Firma.
        </p>
      </div>

      <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="neu">
        <h2 id="neu" className="mb-3 text-base font-semibold">Neue Firma anlegen</h2>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={onSubmit}>
          <div className="space-y-1.5">
            <Label htmlFor="o-name">Firmenname</Label>
            <Input id="o-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="o-mail">E-Mail für die Anmeldung</Label>
            <Input id="o-mail" type="email" required autoComplete="off" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="o-pw">Startpasswort</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="o-pw"
                required
                autoComplete="new-password"
                type={showPassword ? "text" : "password"}
                className="min-w-48 flex-1 font-mono"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Button type="button" variant="outline" onClick={() => { setPassword(generatePassword()); setShowPassword(true); }}>
                Erzeugen
              </Button>
              <Button type="button" variant="outline" onClick={() => setShowPassword((v) => !v)} aria-pressed={showPassword}>
                {showPassword ? "Verbergen" : "Anzeigen"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Mindestens 10 Zeichen. Die Firma muss es beim ersten Login sofort durch ein eigenes Passwort ersetzen. Das neue Passwort siehst du nie.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="o-person">Ansprechperson (optional)</Label>
            <Input id="o-person" maxLength={120} value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="o-phone">Telefon der Ansprechperson (optional)</Label>
            <Input id="o-phone" type="tel" maxLength={40} value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
          </div>
          {formError && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {formError}
            </p>
          )}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={create.isPending}>{create.isPending ? "Wird angelegt …" : "Firma anlegen"}</Button>
          </div>
        </form>

        {credentials && (
          <div role="status" className="mt-4 space-y-2 rounded-md border border-primary/30 bg-accent p-4 text-sm">
            <p className="font-medium text-foreground">„{credentials.company}“ wurde angelegt. Gib diese Zugangsdaten weiter:</p>
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
              <dt className="text-muted-foreground">E-Mail</dt>
              <dd className="font-mono">{credentials.email}</dd>
              <dt className="text-muted-foreground">Startpasswort</dt>
              <dd className="font-mono break-all">{credentials.password}</dd>
            </dl>
            <p className="text-muted-foreground">
              Das Startpasswort wird nur jetzt angezeigt und ist danach nicht mehr abrufbar. Beim ersten Login legt die Firma ein eigenes Passwort fest.
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard?.writeText(`E-Mail: ${credentials.email}\nStartpasswort: ${credentials.password}`).then(
                    () => toast.success("Zugangsdaten kopiert."),
                    () => toast.error("Kopieren war nicht möglich."),
                  );
                }}
              >
                Kopieren
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setCredentials(null)}>
                Ausblenden
              </Button>
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="liste">
        <h2 id="liste" className="mb-3 text-base font-semibold">Firmen</h2>
        {companies.isPending ? (
          <p className="text-sm text-muted-foreground">Wird geladen …</p>
        ) : companies.isError ? (
          <p role="alert" className="text-sm text-destructive">Die Firmen konnten nicht geladen werden.</p>
        ) : companies.data.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Noch keine Firmen.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {companies.data.map((c) => (
              <li key={c.id} className="px-4 py-3 text-sm">
                {editing === c.id ? (
                  <EditCompany company={c} onDone={() => { setEditing(null); void refresh(); }} />
                ) : (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground">{c.name}</p>
                      <p className="truncate text-muted-foreground">
                        {c.contact_email}
                        {c.contact_person ? ` · ${c.contact_person}` : ""}
                        {c.contact_phone ? ` · ${c.contact_phone}` : ""} · angelegt {formatBerlinDate(c.created_at)} ·{" "}
                        <a className="underline" href={buildFormUrl(origin, c.slug)} target="_blank" rel="noopener noreferrer">Formular</a>
                      </p>
                    </div>
                    {c.password_pending && <Badge variant="outline">Erster Login steht aus</Badge>}
                    <Badge variant={c.status === "active" ? "secondary" : "destructive"}>{c.status === "active" ? "Aktiv" : "Gesperrt"}</Badge>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" onClick={() => setEditing(c.id)}>Bearbeiten</Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={resetLink.isPending}
                        title="Schickt der Firma eine E-Mail, mit der sie selbst ein neues Passwort festlegt"
                        onClick={() => {
                          if (window.confirm(`An ${c.contact_email} eine E-Mail zum Zurücksetzen des Passworts senden?`)) resetLink.mutate(c.id);
                        }}
                      >
                        Passwort-Link senden
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={setStatus.isPending}
                        onClick={() => {
                          const next = c.status === "active" ? "suspended" : "active";
                          const ask = next === "suspended" ? `„${c.name}“ sperren? Der Zugang und das Formular sind dann geschlossen.` : `„${c.name}“ wieder freigeben?`;
                          if (window.confirm(ask)) setStatus.mutate({ companyId: c.id, status: next });
                        }}
                      >
                        {c.status === "active" ? "Sperren" : "Freigeben"}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function EditCompany({ company, onDone }: { company: OperatorCompany; onDone: () => void }) {
  const [name, setName] = useState(company.name);
  const [person, setPerson] = useState(company.contact_person ?? "");
  const [phone, setPhone] = useState(company.contact_phone ?? "");
  const save = useMutation({
    mutationFn: () => updateCompany({ data: { companyId: company.id, name, contactPerson: person, contactPhone: phone } }),
    onSuccess: () => {
      toast.success("Gespeichert.");
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <form
      className="grid gap-3 sm:grid-cols-3 sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={`e-name-${company.id}`}>Firmenname</Label>
        <Input id={`e-name-${company.id}`} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`e-person-${company.id}`}>Ansprechperson</Label>
        <Input id={`e-person-${company.id}`} maxLength={120} value={person} onChange={(e) => setPerson(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`e-phone-${company.id}`}>Telefon</Label>
        <Input id={`e-phone-${company.id}`} type="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" size="sm" disabled={save.isPending}>Speichern</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>Abbrechen</Button>
      </div>
    </form>
  );
}
