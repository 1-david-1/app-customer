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
import { createCompany, listCompanies, setCompanyStatus } from "@/lib/operator.functions";

export const Route = createFileRoute("/_authenticated/operator")({
  beforeLoad: ({ context }) => {
    if (!context.isOperator) throw redirect({ to: "/dashboard" });
  },
  component: Betreiber,
});

/** Betreiber-Bereich: Firmen anlegen, einladen, sperren. Zeigt keine Kundendaten. */
function Betreiber() {
  const qc = useQueryClient();
  const companies = useQuery({ queryKey: ["operator-companies"], queryFn: () => listCompanies() });
  const [name, setName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["operator-companies"] });

  const create = useMutation({
    mutationFn: () => createCompany({ data: { name, adminEmail } }),
    onSuccess: async (r) => {
      toast.success(
        r.existingUser
          ? "Firma angelegt. Die Person hatte schon ein Konto und wurde der Firma zugeordnet (keine neue Einladung)."
          : "Firma angelegt. Die Einladung wurde per E-Mail gesendet.",
      );
      setName("");
      setAdminEmail("");
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const setStatus = useMutation({
    mutationFn: (v: { companyId: string; status: "active" | "suspended" }) => setCompanyStatus({ data: v }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-foreground">Betreiber</h1>

      <section className="rounded-lg border border-border bg-card p-4" aria-labelledby="neu">
        <h2 id="neu" className="mb-3 text-base font-semibold">Neue Firma einladen</h2>
        <form
          className="grid gap-3 sm:grid-cols-3 sm:items-end"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="o-name">Firmenname</Label>
            <Input id="o-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="o-mail">E-Mail des Admins</Label>
            <Input id="o-mail" type="email" required value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} />
          </div>
          <Button type="submit" disabled={create.isPending}>{create.isPending ? "Wird angelegt …" : "Firma anlegen und einladen"}</Button>
        </form>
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
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-foreground">{c.name}</p>
                  <p className="truncate text-muted-foreground">
                    {c.contact_email} · angelegt {formatBerlinDate(c.created_at)} ·{" "}
                    <a className="underline" href={buildFormUrl(origin, c.slug)} target="_blank" rel="noopener noreferrer">Formular</a>
                  </p>
                </div>
                <Badge variant={c.status === "active" ? "secondary" : "destructive"}>{c.status === "active" ? "Aktiv" : "Gesperrt"}</Badge>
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
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
