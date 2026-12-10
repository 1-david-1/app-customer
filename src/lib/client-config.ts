/**
 * Prüft, ob dem Browser-Code beim Bauen die Supabase-Angaben mitgegeben wurden. VITE_-Variablen werden beim
 * Bauen eingesetzt: Wer sie erst danach (nur zur Laufzeit) einträgt, hat im Browser leere Werte.
 * Die Meldung nennt nur Namen, nie Werte.
 */
const PLACEHOLDER = /placeholder|your[_-]?(project|key|secret|service|api)|^<.*>$/i;
const bad = (v: string | undefined): boolean => !v || v.trim() === "" || PLACEHOLDER.test(v.trim());

export function clientConfigProblem(c: { url?: string; key?: string }): string | null {
  const names = [bad(c.url) && "VITE_SUPABASE_URL", bad(c.key) && "VITE_SUPABASE_PUBLISHABLE_KEY"].filter(
    (n): n is string => typeof n === "string",
  );
  if (names.length === 0) return null;
  return `Diese Installation ist noch nicht fertig eingerichtet: ${names.join(" und ")} fehlt beim Bauen der App. Bitte als Build-Variable eintragen und die App neu bauen.`;
}
