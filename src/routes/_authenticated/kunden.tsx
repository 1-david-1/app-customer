import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBerlinDate } from "@/lib/berlin-time";
import { getCustomer, listCustomers } from "@/lib/customers.functions";
import { STATUS_LABEL_DE } from "@/lib/inquiry-status";

export const Route = createFileRoute("/_authenticated/kunden")({
  component: Kunden,
});

function CustomerPanel({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["customer", id], queryFn: () => getCustomer({ data: { id } }) });
  if (q.isPending) return <p className="p-3 text-sm text-muted-foreground">Wird geladen …</p>;
  if (q.isError) return <p role="alert" className="p-3 text-sm text-destructive">Der Kunde konnte nicht geladen werden.</p>;
  return (
    <ul className="divide-y divide-border">
      {q.data.inquiries.length === 0 && <li className="p-3 text-sm text-muted-foreground">Keine Anfragen.</li>}
      {q.data.inquiries.map((i) => (
        <li key={i.id} className="flex flex-wrap items-center gap-x-4 px-3 py-2 text-sm">
          <Link to="/anfragen/$id" params={{ id: i.id }} className="font-medium underline">{i.reference}</Link>
          <span className="text-muted-foreground">{STATUS_LABEL_DE[i.status]}</span>
          <span className="text-muted-foreground">{formatBerlinDate(i.created_at)}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{i.description}</span>
        </li>
      ))}
    </ul>
  );
}

function Kunden() {
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => listCustomers() });
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const needle = filter.trim().toLowerCase();
  const rows = (customers.data ?? []).filter(
    (c) => !needle || c.name.toLowerCase().includes(needle) || c.email.toLowerCase().includes(needle),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold text-foreground">Kunden</h1>
        <div className="space-y-1.5">
          <Label htmlFor="filter" className="sr-only">Kunden suchen</Label>
          <Input id="filter" placeholder="Name oder E-Mail suchen" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
      </div>
      {customers.isPending ? (
        <p className="text-sm text-muted-foreground">Wird geladen …</p>
      ) : customers.isError ? (
        <p role="alert" className="text-sm text-destructive">Die Kunden konnten nicht geladen werden. Bitte lade die Seite neu.</p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Keine Kunden gefunden.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {rows.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                aria-expanded={open === c.id}
                onClick={() => setOpen(open === c.id ? null : c.id)}
                className="flex w-full flex-wrap items-center gap-x-4 px-4 py-3 text-left hover:bg-accent/50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{c.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">{c.email}{c.phone ? ` · ${c.phone}` : ""}</span>
                </span>
                <span className="text-sm text-muted-foreground">{c.inquiryCount} {c.inquiryCount === 1 ? "Anfrage" : "Anfragen"}</span>
              </button>
              {open === c.id && <div className="border-t border-border bg-muted/30"><CustomerPanel id={c.id} /></div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
