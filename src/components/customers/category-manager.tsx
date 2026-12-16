import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteCategory, listCategories, saveCategory } from "@/lib/categories.functions";
import { CATEGORY_COLORS, CATEGORY_COLOR_LABEL_DE, type CategoryColor } from "@/lib/categories";
import { SELECT_CLASS } from "@/lib/ui-classes";
import { CategoryChip } from "./category-chip";

/** Eigene Kategorien anlegen, umbenennen, einfärben und löschen. */
export function CategoryManager({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const qc = useQueryClient();
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => listCategories(), enabled: open });
  const [name, setName] = useState("");
  const [color, setColor] = useState<CategoryColor>("green");
  const [editId, setEditId] = useState<string | null>(null);

  const refresh = async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ["categories"] }), qc.invalidateQueries({ queryKey: ["customers"] }), qc.invalidateQueries({ queryKey: ["customer"] })]);
  };
  const save = useMutation({
    mutationFn: () => saveCategory({ data: { id: editId ?? undefined, name, color } }),
    onSuccess: async () => {
      setName("");
      setColor("green");
      setEditId(null);
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteCategory({ data: { id } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Kategorien</DialogTitle>
          <DialogDescription>Mit Kategorien sortierst du deine Kunden, z. B. nach Art der Arbeit oder Stammkunden.</DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
          <div className="min-w-40 flex-1 space-y-1.5">
            <Label htmlFor="cat-name">{editId ? "Kategorie umbenennen" : "Neue Kategorie"}</Label>
            <Input id="cat-name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cat-color">Farbe</Label>
            <select id="cat-color" className={SELECT_CLASS} value={color} onChange={(e) => setColor(e.target.value as CategoryColor)}>
              {CATEGORY_COLORS.map((c) => (
                <option key={c} value={c}>{CATEGORY_COLOR_LABEL_DE[c]}</option>
              ))}
            </select>
          </div>
          <Button type="submit" disabled={save.isPending}>{editId ? "Speichern" : "Hinzufügen"}</Button>
          {editId && (
            <Button type="button" variant="ghost" onClick={() => { setEditId(null); setName(""); setColor("green"); }}>
              Abbrechen
            </Button>
          )}
        </form>

        {categories.isPending ? (
          <p className="text-sm text-muted-foreground">Wird geladen …</p>
        ) : categories.isError ? (
          <p role="alert" className="text-sm text-destructive">Die Kategorien konnten nicht geladen werden.</p>
        ) : categories.data.length === 0 ? (
          <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">Noch keine Kategorien.</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {categories.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <CategoryChip name={c.name} color={c.color} />
                <span className="flex-1 text-muted-foreground">{c.customerCount} {c.customerCount === 1 ? "Kunde" : "Kunden"}</span>
                <Button size="sm" variant="ghost" onClick={() => { setEditId(c.id); setName(c.name); setColor(c.color); }}>Bearbeiten</Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm(`Kategorie „${c.name}“ löschen? Die Kunden bleiben erhalten, verlieren aber diese Kategorie.`)) remove.mutate(c.id);
                  }}
                >
                  Löschen
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
