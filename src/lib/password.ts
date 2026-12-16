/** Passwortregeln und Generator für das Startpasswort (reine Funktionen, gut testbar). */

export const MIN_PASSWORD_LENGTH = 10;
/** bcrypt, das Supabase nutzt, liest nur die ersten 72 Bytes. Längere Passwörter würden stillschweigend abgeschnitten. */
export const MAX_PASSWORD_BYTES = 72;

/** Meldung, wenn das Passwort nicht erlaubt ist, sonst null. `current` ist das bisherige (Start-)Passwort. */
export function passwordProblem(password: string, current?: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Das Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen lang sein.`;
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return `Das Passwort ist zu lang (höchstens ${MAX_PASSWORD_BYTES} Zeichen).`;
  }
  if (password.trim() === "") return "Das Passwort darf nicht nur aus Leerzeichen bestehen.";
  if (current !== undefined && password === current) return "Das neue Passwort muss sich vom bisherigen unterscheiden.";
  return null;
}

const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "-_.!?#";
const ALL = LOWER + UPPER + DIGITS + SYMBOLS;

/**
 * Zufälliges Startpasswort ohne leicht verwechselbare Zeichen (kein 0/O, 1/l/I).
 * `fill` füllt ein Zahlenfeld mit Zufallswerten (im Browser crypto.getRandomValues).
 */
export function generatePassword(length = 16, fill: (a: Uint32Array) => Uint32Array = (a) => crypto.getRandomValues(a)): string {
  const n = Math.max(length, 12);
  const pick = (set: string, r: number) => set[r % set.length];
  const r = fill(new Uint32Array(n * 2));
  const chars = [pick(LOWER, r[0]), pick(UPPER, r[1]), pick(DIGITS, r[2]), pick(SYMBOLS, r[3])];
  for (let i = chars.length; i < n; i++) chars.push(pick(ALL, r[i]));
  // Mischen (Fisher-Yates) mit den restlichen Zufallswerten
  for (let i = chars.length - 1; i > 0; i--) {
    const j = r[n + (i % n)] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
