/** Kleine, abhängigkeitsfreie Prüffunktionen für Eingaben (reine Logik, gut testbar). */

export type Validation<T> = { ok: true; value: T } | { ok: false; message: string };

export function fail(message: string): { ok: false; message: string } {
  return { ok: false, message };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/** Getrimmter Text oder null, wenn der Wert kein Text ist. Kürzt nie. */
export function cleanText(v: unknown): string | null {
  return typeof v === "string" ? v.trim() : null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function isEmail(v: string): boolean {
  return v.length <= 254 && EMAIL_RE.test(v);
}

/** Nur https-Adressen (kein javascript:, kein http:). */
export function isHttpsUrl(v: string): boolean {
  if (v.length > 500) return false;
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
}
