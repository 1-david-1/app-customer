/** Kalendertage als Text „YYYY-MM-DD“ (reine Funktionen, ohne Zeitzonen-Fallen). */

const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** true, wenn der Text ein echtes Kalenderdatum ist (kein 31.02.). */
export function isDateKey(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = KEY_RE.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const DAY_MS = 86_400_000;

/** Tage seit 1970-01-01 für einen gültigen Schlüssel. */
export function dayNumber(key: string): number {
  const m = KEY_RE.exec(key);
  if (!m) throw new Error(`Ungültiges Datum: ${key}`);
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
}

export function keyFromDayNumber(n: number): string {
  const d = new Date(n * DAY_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function addDaysKey(key: string, days: number): string {
  return keyFromDayNumber(dayNumber(key) + days);
}

/** Tage von `from` bis `to` (positiv, wenn `to` später liegt). */
export function diffDays(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** ISO-Wochentag: 1 = Montag ... 7 = Sonntag. */
export function isoWeekdayOfKey(key: string): number {
  const wd = new Date(dayNumber(key) * DAY_MS).getUTCDay();
  return wd === 0 ? 7 : wd;
}

/** Montag der Woche, in die der Tag fällt. */
export function mondayOfKey(key: string): string {
  return addDaysKey(key, -(isoWeekdayOfKey(key) - 1));
}

/** „2026-12“ */
export function monthOfKey(key: string): string {
  return key.slice(0, 7);
}

/** Der Monat, `offset` Monate nach (oder vor) dem Monat von `key`, als „YYYY-MM“. */
export function addMonths(monthKey: string, offset: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const total = y * 12 + (m - 1) + offset;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}
