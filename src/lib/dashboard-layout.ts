/** Eigene Übersicht: welche Bausteine sichtbar sind und in welcher Reihenfolge (reine Funktionen). */
import { fail, type Validation } from "@/lib/validation";

export const DASHBOARD_WIDGETS = [
  { id: "inquiries", label: "Anfragen", description: "Neue, überfällige und zu prüfende Anfragen" },
  { id: "appointments", label: "Termine", description: "Termine heute und diese Woche" },
  { id: "capacity", label: "Kapazität", description: "Wie viele Aufträge noch möglich sind" },
  { id: "employees", label: "Mitarbeiter", description: "Wer ist frei, wer im Einsatz" },
  { id: "finance", label: "Finanzen", description: "Einnahmen, Ausgaben und offene Posten" },
  { id: "weekly_chart", label: "Anfragen pro Woche", description: "Verlauf der letzten 8 Wochen" },
] as const;

export type WidgetId = (typeof DASHBOARD_WIDGETS)[number]["id"];
export type WidgetState = { id: WidgetId; visible: boolean };

const IDS = DASHBOARD_WIDGETS.map((w) => w.id as string);

export function defaultLayout(): WidgetState[] {
  return DASHBOARD_WIDGETS.map((w) => ({ id: w.id, visible: true }));
}

/**
 * Macht aus gespeicherten Daten eine vollständige Liste: unbekannte und doppelte Bausteine entfallen,
 * neue Bausteine (nach einem Update der App) kommen sichtbar ans Ende. Leere Eingabe = Standard.
 */
export function normalizeLayout(raw: unknown): WidgetState[] {
  if (!Array.isArray(raw) || raw.length === 0) return defaultLayout();
  const seen = new Set<string>();
  const out: WidgetState[] = [];
  for (const item of raw) {
    const r = item as { id?: unknown; visible?: unknown };
    if (typeof r?.id !== "string" || !IDS.includes(r.id) || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({ id: r.id as WidgetId, visible: r.visible !== false });
  }
  for (const w of DASHBOARD_WIDGETS) if (!seen.has(w.id)) out.push({ id: w.id, visible: true });
  return out;
}

export function validateLayout(raw: unknown): Validation<WidgetState[]> {
  const list = (typeof raw === "object" && raw !== null ? (raw as { widgets?: unknown }).widgets : null) as unknown;
  if (!Array.isArray(list) || list.length > DASHBOARD_WIDGETS.length) return fail("Ungültige Übersicht.");
  for (const item of list) {
    const r = item as { id?: unknown; visible?: unknown };
    if (typeof r?.id !== "string" || !IDS.includes(r.id) || typeof r.visible !== "boolean") return fail("Ungültige Übersicht.");
  }
  if (new Set(list.map((i: { id: string }) => i.id)).size !== list.length) return fail("Ungültige Übersicht.");
  return { ok: true, value: normalizeLayout(list) };
}

/** Verschiebt einen Baustein um eine Stelle nach oben (-1) oder unten (+1). */
export function moveWidget(list: WidgetState[], id: WidgetId, delta: -1 | 1): WidgetState[] {
  const i = list.findIndex((w) => w.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
