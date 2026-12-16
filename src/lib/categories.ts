/** Kategorien für Kunden: Farben und Prüfung (reine Funktionen). */
import { cleanText, fail, isUuid, type Validation } from "@/lib/validation";

export const CATEGORY_COLORS = ["green", "blue", "amber", "purple", "red", "gray"] as const;
export type CategoryColor = (typeof CATEGORY_COLORS)[number];

export const CATEGORY_COLOR_LABEL_DE: Record<CategoryColor, string> = {
  green: "Grün",
  blue: "Blau",
  amber: "Gelb",
  purple: "Violett",
  red: "Rot",
  gray: "Grau",
};

/** Tailwind-Klassen je Farbe (Text, Hintergrund, Rand). Feste Zeichenketten, damit Tailwind sie findet. */
export const CATEGORY_COLOR_CLASS: Record<CategoryColor, string> = {
  green: "bg-emerald-50 text-emerald-900 border-emerald-300",
  blue: "bg-sky-50 text-sky-900 border-sky-300",
  amber: "bg-amber-50 text-amber-900 border-amber-300",
  purple: "bg-violet-50 text-violet-900 border-violet-300",
  red: "bg-rose-50 text-rose-900 border-rose-300",
  gray: "bg-muted text-foreground border-border",
};

export type CategoryInput = { id?: string; name: string; color: CategoryColor };

export function validateCategory(raw: unknown): Validation<CategoryInput> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (r.id !== undefined && r.id !== null && !isUuid(r.id)) return fail("Ungültige Kategorie.");
  const name = cleanText(r.name);
  if (!name) return fail("Bitte gib einen Namen für die Kategorie an.");
  if (name.length > 60) return fail("Der Name ist zu lang (höchstens 60 Zeichen).");
  const color = (CATEGORY_COLORS as readonly unknown[]).includes(r.color) ? (r.color as CategoryColor) : "green";
  return { ok: true, value: { ...(isUuid(r.id) ? { id: r.id } : {}), name, color } };
}

/** Kategorien, die einem Kunden zugeordnet werden sollen: nur gültige, eindeutige IDs (höchstens 20). */
export function validateCategoryIds(raw: unknown): Validation<string[]> {
  if (!Array.isArray(raw)) return fail("Ungültige Kategorien.");
  if (raw.length > 20) return fail("Es sind höchstens 20 Kategorien je Kunde möglich.");
  if (!raw.every(isUuid)) return fail("Ungültige Kategorien.");
  return { ok: true, value: [...new Set(raw as string[])] };
}
