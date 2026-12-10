/**
 * Prüft die Einrichtung (Umgebungsvariablen) und beschreibt Lücken auf Deutsch.
 * Nennt nur Namen, nie Werte. Reine Logik, damit sie getestet werden kann.
 */
import { isUsableServiceKey } from "@/lib/service-key";

export type EnvReport = { missing: string[]; placeholders: string[]; optionalMissing: string[] };
type Env = Record<string, string | undefined>;

const PLACEHOLDER = /your[_-]?(project|key|secret|service|api)|placeholder|^<.*>$|^ein-langes-zufaelliges-geheimnis$/i;
const URL_LABEL = "SUPABASE_URL (oder VITE_SUPABASE_URL)";

/**
 * Fasst Laufzeit-Variablen (process.env) und beim Bauen eingesetzte VITE_-Werte zusammen. Der Server fällt auf die
 * VITE_-Werte zurück; ohne diese Zusammenführung würde die Prüfung sie fälschlich als fehlend melden.
 * Laufzeit-Werte haben Vorrang.
 */
export function mergeBuildEnv(runtime: Env, build: Env | undefined): Env {
  const out: Env = {};
  for (const key of ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"]) {
    const value = build?.[key];
    if (value !== undefined) out[key] = value;
  }
  for (const [key, value] of Object.entries(runtime)) if (value !== undefined) out[key] = value;
  return out;
}

const blank = (v: string | undefined) => v === undefined || v.trim() === "";

export function checkEnv(env: Env): EnvReport {
  const missing: string[] = [];
  const placeholders: string[] = [];
  const optionalMissing: string[] = [];

  const required: [string, string | undefined, ((v: string) => boolean) | undefined][] = [
    [URL_LABEL, env.SUPABASE_URL || env.VITE_SUPABASE_URL, undefined],
    ["VITE_SUPABASE_PUBLISHABLE_KEY", env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY, undefined],
    ["SUPABASE_SERVICE_ROLE_KEY", env.SUPABASE_SERVICE_ROLE_KEY, isUsableServiceKey],
  ];
  for (const [label, value, usable] of required) {
    if (blank(value)) missing.push(label);
    else if (PLACEHOLDER.test(value!.trim()) || (usable && !usable(value!))) placeholders.push(label);
  }

  for (const name of ["RESEND_API_KEY", "PUBLIC_SITE_URL", "CRON_SECRET"]) {
    const value = env[name];
    if (blank(value)) optionalMissing.push(name);
    else if (PLACEHOLDER.test(value!.trim())) placeholders.push(name);
  }
  return { missing, placeholders, optionalMissing };
}

const OPTIONAL_HINT: Record<string, string> = {
  RESEND_API_KEY: "ohne ihn werden keine E-Mails versendet",
  PUBLIC_SITE_URL: "Links in E-Mails zeigen sonst auf localhost",
  CRON_SECRET: "ohne ihn bleibt der Cron-Endpunkt geschlossen",
};

/** Verständliche Zeilen für das Terminal; leer, wenn alles in Ordnung ist. */
export function describeEnvProblems(r: EnvReport): string[] {
  const lines: string[] = [];
  if (r.missing.length) lines.push(`Es fehlen Pflichtangaben in .env: ${r.missing.join(", ")}`);
  if (r.placeholders.length) {
    lines.push(`Noch Platzhalter aus .env.example, bitte echte Werte eintragen: ${r.placeholders.join(", ")}`);
  }
  if (r.optionalMissing.length) {
    lines.push(
      `Nicht gesetzt (optional, aber empfohlen): ${r.optionalMissing.map((n) => `${n} (${OPTIONAL_HINT[n] ?? "optional"})`).join(", ")}`,
    );
  }
  if (r.missing.length || r.placeholders.length) {
    lines.push("Die Datei heißt .env (nicht .env.example) und liegt im Projektordner. Nach jeder Änderung den Server neu starten. Siehe README.");
  }
  return lines;
}
