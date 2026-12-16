import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { berlinDateKey } from "@/lib/berlin-time";
import { listCustomers } from "@/lib/customers.functions";
import { createPayment } from "@/lib/finance.functions";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, type Direction } from "@/lib/finance";
import { SELECT_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/**
 * Schnellerfassung (Einnahme oder Ausgabe, Betrag, bezahlt heute) und, auf Wunsch, die ausführliche Form
 * für Rechnungen mit Fälligkeit, Kunde und Gegenseite.
 */
export function PaymentForm() {
  const qc = useQueryClient();
  const [direction, setDirection] = useState<Direction>("income");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [more, setMore] = useState(false);
  const [paid, setPaid] = useState(true);
  const [occurredOn, setOccurredOn] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [counterparty, setCounterparty] = useState("");
  const [customerId, setCustomerId] = useState("");
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => listCustomers(), enabled: more });

  const create = useMutation({
    mutationFn: () =>
      createPayment({
        data: {
          direction,
          amount,
          description,
          category,
          paid: more ? paid : true,
          occurredOn: more ? occurredOn : "",
          dueOn: more ? dueOn : "",
          counterparty: more ? counterparty : "",
          customerId: more ? customerId : "",
        },
      }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["finance"] }), qc.invalidateQueries({ queryKey: ["payments"] })]);
      toast.success(direction === "income" ? "Einnahme gebucht." : "Ausgabe gebucht.");
      setAmount("");
      setDescription("");
      setCounterparty("");
      setDueOn("");
      setCustomerId("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const categories = direction === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-lg border border-border bg-card p-4" aria-label="Zahlung erfassen">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Schnell buchen</h2>
        <div role="radiogroup" aria-label="Art der Zahlung" className="inline-flex rounded-md border border-border p-0.5">
          {(["income", "expense"] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={direction === d}
              onClick={() => { setDirection(d); setCategory(""); }}
              className={cn("rounded px-3 py-1 text-sm", direction === d ? (d === "income" ? "bg-primary text-primary-foreground" : "bg-destructive text-destructive-foreground") : "text-muted-foreground hover:bg-accent")}
            >
              {d === "income" ? "Einnahme" : "Ausgabe"}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[9rem_1fr_12rem]">
        <div className="space-y-1.5">
          <Label htmlFor="pf-amount">Betrag in €</Label>
          <Input id="pf-amount" inputMode="decimal" required placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pf-desc">Wofür? (optional)</Label>
          <Input id="pf-desc" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pf-cat">Kategorie</Label>
          <select id="pf-cat" className={SELECT_CLASS} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Ohne Kategorie</option>
            {categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      {more && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="pf-date">Rechnungs-/Buchungsdatum</Label>
            <Input id="pf-date" type="date" value={occurredOn || berlinDateKey(new Date())} onChange={(e) => setOccurredOn(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pf-due">Fällig am</Label>
            <Input id="pf-due" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pf-party">{direction === "income" ? "Von" : "An"} (optional)</Label>
            <Input id="pf-party" maxLength={120} value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pf-customer">Kunde (optional)</Label>
            <select id="pf-customer" className={SELECT_CLASS} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">Ohne Kunde</option>
              {(customers.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
            Schon bezahlt (sonst als offener Posten)
          </label>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={create.isPending}>{create.isPending ? "Wird gebucht …" : "Buchen"}</Button>
        <button type="button" className="text-sm text-muted-foreground underline" aria-expanded={more} onClick={() => setMore((v) => !v)}>
          {more ? "Weniger Angaben" : "Mehr Angaben (Fälligkeit, Kunde, offene Rechnung)"}
        </button>
      </div>
    </form>
  );
}
