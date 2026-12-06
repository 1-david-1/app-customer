/** Reine Berechnungen für die Übersichtsseite. Tage und Wochen zählen in deutscher Ortszeit. */
import { berlinDayFrom, berlinParts, berlinWallTimeToDate } from "@/lib/berlin-time";

const DAY_MS = 86_400_000;

function midnight(day: { year: number; month: number; day: number }): Date {
  return berlinWallTimeToDate(day.year, day.month, day.day, 0, 0);
}

/** Beginn (einschließlich) und Ende (ausschließlich) des Berliner Kalendertags von `now`. */
export function berlinDayRange(now: Date): { from: Date; to: Date } {
  return { from: midnight(berlinDayFrom(now, 0)), to: midnight(berlinDayFrom(now, 1)) };
}

/** Montag 00:00 bis nächster Montag 00:00 (Berliner Zeit) der Woche von `now`. */
export function berlinWeekRange(now: Date): { from: Date; to: Date } {
  const { isoWeekday } = berlinParts(now);
  return {
    from: midnight(berlinDayFrom(now, -(isoWeekday - 1))),
    to: midnight(berlinDayFrom(now, 7 - (isoWeekday - 1))),
  };
}

/** Berliner Montag (als „YYYY-MM-DD“) der Woche, in die der Zeitpunkt fällt. */
function mondayKey(date: Date): string {
  const { isoWeekday } = berlinParts(date);
  return berlinDayFrom(date, -(isoWeekday - 1)).key;
}

/** Anzahl Anfragen je Woche für die letzten `weeks` Wochen (älteste zuerst, fehlende Wochen mit 0). */
export function weeklyBuckets(createdAt: string[], now: Date, weeks: number): { weekStart: string; count: number }[] {
  const counts = new Map<string, number>();
  const currentMonday = mondayKey(now);
  const [y, m, d] = currentMonday.split("-").map(Number);
  const keys: string[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const cal = new Date(Date.UTC(y, m - 1, d - 7 * i));
    const key = `${cal.getUTCFullYear()}-${String(cal.getUTCMonth() + 1).padStart(2, "0")}-${String(cal.getUTCDate()).padStart(2, "0")}`;
    keys.push(key);
    counts.set(key, 0);
  }
  for (const iso of createdAt) {
    const t = new Date(iso);
    if (Number.isNaN(t.getTime())) continue;
    const key = mondayKey(t);
    if (counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return keys.map((weekStart) => ({ weekStart, count: counts.get(weekStart) ?? 0 }));
}

/** Durchschnittliche Stunden bis zur ersten Reaktion; nur Anfragen mit Reaktion. null, wenn es keine gibt. */
export function averageResponseHours(rows: { created_at: string; first_response_at: string | null }[]): number | null {
  const hours: number[] = [];
  for (const r of rows) {
    if (!r.first_response_at) continue;
    const diff = new Date(r.first_response_at).getTime() - new Date(r.created_at).getTime();
    if (Number.isNaN(diff) || diff < 0) continue;
    hours.push(diff / (DAY_MS / 24));
  }
  if (hours.length === 0) return null;
  return Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10;
}
