import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { CategoryManager } from "@/components/customers/category-manager";
import { CategoryChip } from "@/components/customers/category-chip";
import { CustomerDetailView } from "@/components/customers/customer-detail";
import { NewCustomerDialog } from "@/components/customers/customer-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsDesktop } from "@/hooks/use-media-query";
import { listCategories } from "@/lib/categories.functions";
import { listCustomers } from "@/lib/customers.functions";
import { cn } from "@/lib/utils";
import { SELECT_CLASS } from "@/lib/ui-classes";
import { isUuid } from "@/lib/validation";

export const Route = createFileRoute("/_authenticated/kunden")({
  // Der geöffnete Kunde steht in der Adresse (?kunde=…): verlinkbar, und „Zurück“ schließt die Details.
  validateSearch: (search: Record<string, unknown>): { kunde?: string } => (isUuid(search.kunde) ? { kunde: search.kunde } : {}),
  component: Kunden,
});

/**
 * Kundenübersicht. Ein Klick öffnet die Details: auf großen Bildschirmen in einem Panel rechts neben der Liste,
 * auf kleinen als Overlay mit „Schließen“-Button.
 */
function Kunden() {
  const navigate = useNavigate({ from: Route.fullPath });
  const { kunde } = Route.useSearch();
  const isDesktop = useIsDesktop();
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => listCustomers() });
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => listCategories() });
  const [filter, setFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [manageOpen, setManageOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);

  const needle = filter.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (customers.data ?? []).filter(
        (c) =>
          (!needle || c.name.toLowerCase().includes(needle) || c.email.toLowerCase().includes(needle)) &&
          (!categoryFilter || c.categoryIds.includes(categoryFilter)),
      ),
    [customers.data, needle, categoryFilter],
  );
  const categoryById = useMemo(() => new Map((categories.data ?? []).map((c) => [c.id, c])), [categories.data]);

  const open = (id: string) => navigate({ search: { kunde: id } });
  const close = () => navigate({ search: {} });

  const detail = kunde ? <CustomerDetailView key={kunde} customerId={kunde} onClose={close} onDeleted={close} /> : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold text-foreground">Kunden</h1>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="filter" className="sr-only">Kunden suchen</Label>
            <Input id="filter" placeholder="Name oder E-Mail suchen" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cat-filter" className="sr-only">Nach Kategorie filtern</Label>
            <select id="cat-filter" className={cn(SELECT_CLASS, "w-44")} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="">Alle Kategorien</option>
              {(categories.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <Button variant="outline" onClick={() => setManageOpen(true)}>Kategorien</Button>
          <Button onClick={() => setNewOpen(true)}>Kunde anlegen</Button>
        </div>
      </div>

      <div className={cn("grid gap-4", kunde && isDesktop ? "lg:grid-cols-[minmax(0,1fr)_28rem] xl:grid-cols-[minmax(0,1fr)_32rem]" : "grid-cols-1")}>
        <div className="min-w-0">
          {customers.isPending ? (
            <p className="text-sm text-muted-foreground">Wird geladen …</p>
          ) : customers.isError ? (
            <p role="alert" className="text-sm text-destructive">Die Kunden konnten nicht geladen werden. Bitte lade die Seite neu.</p>
          ) : rows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              {customers.data.length === 0 ? "Noch keine Kunden. Lege den ersten Kunden an oder warte auf eine Anfrage." : "Keine Kunden gefunden."}
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {rows.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-expanded={kunde === c.id}
                    aria-controls="kunden-details"
                    onClick={() => (kunde === c.id ? close() : open(c.id))}
                    className={cn("flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-accent/50", kunde === c.id && "bg-accent")}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">{c.name}</span>
                      <span className="block truncate text-sm text-muted-foreground">{c.email}{c.phone ? ` · ${c.phone}` : ""}</span>
                      {c.categoryIds.length > 0 && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {c.categoryIds.map((id) => {
                            const cat = categoryById.get(id);
                            return cat ? <CategoryChip key={id} name={cat.name} color={cat.color} /> : null;
                          })}
                        </span>
                      )}
                    </span>
                    <span className="text-sm text-muted-foreground">{c.inquiryCount} {c.inquiryCount === 1 ? "Anfrage" : "Anfragen"}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Große Bildschirme: Panel rechts, bleibt beim Scrollen sichtbar */}
        {kunde && isDesktop && (
          <aside id="kunden-details" aria-label="Kundendetails" className="sticky top-4 h-[calc(100vh-2rem)] self-start overflow-hidden rounded-lg border border-border bg-card">
            {detail}
          </aside>
        )}
      </div>

      {/* Kleine Bildschirme: Overlay mit Schließen-Button */}
      <Sheet open={!!kunde && !isDesktop} onOpenChange={(o) => !o && close()}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-lg [&>button.absolute]:hidden">
          <SheetHeader className="sr-only">
            <SheetTitle>Kundendetails</SheetTitle>
            <SheetDescription>Kontakt, Kategorien, Bilder und Anfragen des Kunden</SheetDescription>
          </SheetHeader>
          <div id="kunden-details" className="min-h-0 flex-1">{detail}</div>
        </SheetContent>
      </Sheet>

      <CategoryManager open={manageOpen} onOpenChange={setManageOpen} />
      <NewCustomerDialog open={newOpen} onOpenChange={setNewOpen} onCreated={open} />
    </div>
  );
}
