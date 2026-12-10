#!/usr/bin/env node
/* eslint-disable */
/**
 * GreenDesk – Selbstdiagnose.  Aufruf:  npm run diagnose   (optional:  npm run diagnose -- --url=http://localhost:3000)
 *
 * Prüft Einrichtung (.env, Pakete), Supabase (Erreichbarkeit, Tabellen, Foto-Bucket) und, wenn die App läuft,
 * die Seiten selbst. Läuft ohne die App und ohne Zusatzpakete (nur Node). Die Ausgabe enthält nie Schlüssel oder Passwörter.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// ---------- reine Hilfsfunktionen (getestet in src/lib/__tests__/diagnose.test.ts) ----------

export function parseEnvFile(text) {
  const env = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    const quoted = value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")));
    value = quoted ? value.slice(1, -1) : value.replace(/\s+#.*$/, "");
    env[m[1]] = value;
  }
  return env;
}

// Muss mit src/lib/server/env-check.ts und src/lib/service-key.ts übereinstimmen (ein Test prüft das).
const PLACEHOLDER = /your[_-]?(project|key|secret|service|api)|placeholder|^<.*>$|^ein-langes-zufaelliges-geheimnis$/i;
const SERVICE_KEY_PLACEHOLDERS = [/^placeholder/i, /^sb_secret_x+$/i, /your[_-]?(secret|key|service)/i, /^<.*>$/];
const URL_LABEL = "SUPABASE_URL (oder VITE_SUPABASE_URL)";
const blank = (v) => v === undefined || v === null || String(v).trim() === "";
function isUsableServiceKey(value) {
  if (!value) return false;
  const v = String(value).trim();
  return v.length >= 20 && !SERVICE_KEY_PLACEHOLDERS.some((re) => re.test(v));
}

export function checkEnv(env) {
  const missing = [];
  const placeholders = [];
  const optionalMissing = [];
  const required = [
    [URL_LABEL, env.SUPABASE_URL || env.VITE_SUPABASE_URL, undefined],
    ["VITE_SUPABASE_PUBLISHABLE_KEY", env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY, undefined],
    ["SUPABASE_SERVICE_ROLE_KEY", env.SUPABASE_SERVICE_ROLE_KEY, isUsableServiceKey],
  ];
  for (const [label, value, usable] of required) {
    if (blank(value)) missing.push(label);
    else if (PLACEHOLDER.test(String(value).trim()) || (usable && !usable(value))) placeholders.push(label);
  }
  for (const name of ["RESEND_API_KEY", "PUBLIC_SITE_URL", "CRON_SECRET"]) {
    const value = env[name];
    if (blank(value)) optionalMissing.push(name);
    else if (PLACEHOLDER.test(String(value).trim())) placeholders.push(name);
  }
  return { missing, placeholders, optionalMissing };
}

/** Vite braucht Node 20.19+ oder 22.12+. */
export function nodeVersionOk(version) {
  const [major, minor] = String(version).split(".").map(Number);
  return (major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major > 22;
}

/** Gerade Hauptversionen sind Langzeitversionen (LTS), ungerade (z. B. 25) nur kurz unterstützt. */
export function isLtsNode(version) {
  return Number(String(version).split(".")[0]) % 2 === 0;
}

const unescapeHtml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** Die Ursache, die die Notfall-Seite im Entwicklungsmodus anzeigt (oder null). */
export function extractDetail(html) {
  const m = /<pre class="detail">([\s\S]*?)<\/pre>/.exec(String(html));
  return m ? unescapeHtml(m[1]).trim() : null;
}

export function classifyPage(status, body) {
  const text = String(body ?? "");
  if (text.includes("Diese Seite konnte nicht geladen werden") || text.includes("This page didn't load")) {
    return { kind: "fallback", old: text.includes("This page didn't load"), detail: extractDetail(text) };
  }
  if (text.includes("Die Seite konnte nicht geladen werden")) return { kind: "route-error", detail: extractDetail(text) };
  if (status >= 500) return { kind: "server-error", detail: extractDetail(text) };
  if (status >= 300 && status < 400) return { kind: "redirect" };
  if (status >= 200 && status < 300) return { kind: "ok" };
  return { kind: "other" };
}

/** Beurteilt die Antwort der Datenbank-Schnittstelle (PostgREST) und nennt bei Fehlern, was zu tun ist. */
export function interpretRest(status, text) {
  if (status >= 200 && status < 300) return { ok: true };
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  const code = json?.code;
  const message = String(json?.message ?? "");
  if (code === "PGRST205" || code === "42P01" || /could not find the table|does not exist/i.test(message)) {
    return {
      ok: false,
      advice:
        "Die Tabelle fehlt: Die Migrationen aus supabase/migrations wurden nicht (vollständig) angewendet. Wurden sie gerade erst angewendet, hilft in Supabase: Settings, API, „Reload schema“.",
    };
  }
  if (status === 401 || status === 403 || code === "PGRST301" || /invalid api key|jwt/i.test(message)) {
    return { ok: false, advice: "Der Schlüssel wurde abgelehnt. SUPABASE_SERVICE_ROLE_KEY prüfen: richtiges Projekt, echter Wert, kein Platzhalter." };
  }
  return { ok: false, advice: `Unerwartete Antwort ${status}${message ? `: ${message}` : ""}` };
}

// ---------- Ablauf ----------

async function http(url, init = {}, ms = 8000) {
  try {
    const r = await fetch(url, { redirect: "manual", ...init, signal: AbortSignal.timeout(ms) });
    return { ok: true, status: r.status, text: await r.text() };
  } catch (e) {
    return { ok: false, error: e?.cause?.code || e?.code || e?.name || String(e) };
  }
}

const TABLES = [
  "companies", "company_members", "platform_operators", "services", "customers", "inquiries",
  "inquiry_photos", "inquiry_events", "appointments", "email_outbox", "audit_log", "rate_limit_hits",
];

export async function main(argv = process.argv.slice(2)) {
  const problems = [];
  const say = (tag, text) => console.log(`  [${tag}] ${text}`);
  const problem = (title, action) => {
    problems.push({ title, action });
    say("FEHLER", `${title}\n           -> ${action}`);
  };
  const section = (title) => console.log(`\n${title}`);

  console.log("GreenDesk Diagnose (die Ausgabe enthält keine Schlüssel oder Passwörter)");
  const baseArg = argv.find((a) => a.startsWith("--url="));
  const base = (baseArg ? baseArg.slice(6) : "http://localhost:3000").replace(/\/+$/, "");

  section("1. Programme und Dateien");
  const node = process.versions.node;
  if (nodeVersionOk(node)) {
    say("OK", `Node ${node}`);
    if (!isLtsNode(node)) say("HINWEIS", `Node ${node} ist keine Langzeitversion (LTS). Macht npm install oder npm run dev Probleme: Node 22 LTS von nodejs.org installieren.`);
  } else problem(`Node ${node} ist zu alt`, "Node 22 (ab 22.12) oder 20 (ab 20.19) installieren, dann npm install erneut ausführen.");
  for (const [file, hint] of [
    ["package.json", "Der Befehl muss im Projektordner ausgeführt werden (dort, wo package.json liegt)."],
    ["node_modules/vite", "npm install ausführen."],
    ["node_modules/@tanstack/react-start", "npm install ausführen."],
  ]) {
    if (existsSync(file)) say("OK", file);
    else problem(`${file} fehlt`, hint);
  }
  if (existsSync(join("src", "routeTree.gen.ts"))) say("OK", "src/routeTree.gen.ts (Routen erzeugt)");
  else say("HINWEIS", "src/routeTree.gen.ts fehlt noch. Sie entsteht beim ersten Start von npm run dev.");

  section("2. Einstellungen (.env)");
  let fileEnv = {};
  if (existsSync(".env")) {
    fileEnv = parseEnvFile(readFileSync(".env", "utf8"));
    say("OK", `.env gefunden (${Object.keys(fileEnv).length} Einträge)`);
  } else {
    problem(".env fehlt", "Die Datei .env.example nach .env kopieren (genau dieser Name, im Projektordner) und echte Werte eintragen.");
  }
  const env = { ...fileEnv, ...Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined)) };
  const report = checkEnv(env);
  if (report.missing.length) problem(`Es fehlen: ${report.missing.join(", ")}`, "In .env eintragen (Werte aus Supabase: Project Settings, API) und den Server neu starten.");
  if (report.placeholders.length) problem(`Noch Platzhalter: ${report.placeholders.join(", ")}`, "Echte Werte eintragen. Die Beispielwerte aus .env.example funktionieren nicht.");
  if (!report.missing.length && !report.placeholders.length) say("OK", "Pflichtangaben für Supabase sind gesetzt");
  for (const name of report.optionalMissing) {
    const why = { RESEND_API_KEY: "ohne ihn werden keine E-Mails versendet", PUBLIC_SITE_URL: "Links in E-Mails zeigen sonst auf localhost", CRON_SECRET: "ohne ihn bleibt der Cron-Endpunkt geschlossen" }[name];
    say("HINWEIS", `${name} nicht gesetzt (${why})`);
  }

  const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").trim();
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const publishable = (env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || "").trim();
  let slugs = [];
  section("3. Supabase");
  if (!/^https?:\/\//.test(url) || !isUsableServiceKey(serviceKey) || PLACEHOLDER.test(url)) {
    say("HINWEIS", "Übersprungen: URL oder Dienstschlüssel fehlen noch (siehe Punkt 2).");
  } else {
    say("INFO", `Projekt: ${new URL(url).host}`);
    const headers = (key) => ({ apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}) });
    const health = await http(`${url}/auth/v1/health`, { headers: headers(publishable || serviceKey) });
    if (!health.ok) problem(`Supabase ist nicht erreichbar (${health.error})`, "Internetverbindung und die URL in .env prüfen. Pausierte Projekte im Supabase-Dashboard fortsetzen.");
    else if (health.status >= 400) problem(`Anmeldedienst antwortet mit ${health.status}`, "Die URL und den publishable Schlüssel (VITE_SUPABASE_PUBLISHABLE_KEY) prüfen.");
    else say("OK", "Supabase ist erreichbar");

    if (health.ok) {
      const results = await Promise.all(
        TABLES.map(async (t) => [t, await http(`${url}/rest/v1/${t}?select=*&limit=1`, { headers: headers(serviceKey) })]),
      );
      const missingTables = [];
      let rejected = null;
      for (const [t, r] of results) {
        if (!r.ok) continue;
        const verdict = interpretRest(r.status, r.text);
        if (verdict.ok) continue;
        if (verdict.advice.startsWith("Die Tabelle fehlt")) missingTables.push(t);
        else rejected = verdict.advice;
      }
      if (rejected) problem("Datenbank lehnt den Dienstschlüssel ab oder antwortet unerwartet", rejected);
      else if (missingTables.length) problem(`Tabellen fehlen: ${missingTables.join(", ")}`, interpretRest(404, '{"code":"PGRST205"}').advice);
      else say("OK", `Alle ${TABLES.length} Tabellen sind vorhanden`);

      const ops = results.find(([t]) => t === "platform_operators")?.[1];
      if (ops?.ok && ops.status === 200 && JSON.parse(ops.text || "[]").length === 0) {
        say("HINWEIS", "Noch kein Betreiber angelegt (README, Einrichtung Schritt 5: insert into platform_operators ...).");
      }
      const companies = await http(`${url}/rest/v1/companies?select=slug&status=eq.active&limit=3`, { headers: headers(serviceKey) });
      if (companies.ok && companies.status === 200) {
        try { slugs = JSON.parse(companies.text).map((c) => c.slug); } catch {}
        say("INFO", slugs.length ? `Firmen: ${slugs.join(", ")}` : "Noch keine aktive Firma angelegt.");
      }
      const bucket = await http(`${url}/storage/v1/bucket/inquiry-photos`, { headers: headers(serviceKey) });
      if (bucket.ok && bucket.status === 200) say("OK", "Foto-Speicher (inquiry-photos) vorhanden");
      else if (bucket.ok) problem("Foto-Speicher (inquiry-photos) fehlt", "Die Migration 20261201000200_storage.sql anwenden.");
    }
  }

  section(`4. Läuft die App? (${base})`);
  const pages = [
    ["GET", "/", "Startseite"],
    ["GET", "/auth", "Anmeldung"],
    ["GET", `/anfrage/${slugs[0] ?? "diagnose"}`, "Anfrage-Formular"],
    ["POST", "/api/cron/run", "Server-Schnittstelle (Cron)"],
  ];
  let reached = false;
  for (const [method, path, name] of pages) {
    const r = await http(`${base}${path}`, { method });
    if (!r.ok) {
      say("HINWEIS", `${name} ${method} ${path}: keine Verbindung (${r.error})`);
      if (!reached) {
        say("HINWEIS", "Die App läuft hier nicht. In einem zweiten Terminal npm run dev starten und die Diagnose erneut ausführen.");
        break;
      }
      continue;
    }
    reached = true;
    if (path === "/api/cron/run") {
      if (r.status === 401 || r.status === 503) say("OK", `${name}: antwortet erwartungsgemäß (${r.status})`);
      else problem(`${name}: unerwartete Antwort ${r.status}`, "Terminal von npm run dev ansehen.");
      continue;
    }
    const c = classifyPage(r.status, r.text);
    if (c.kind === "ok" || c.kind === "redirect") say("OK", `${name} ${path}: ${r.status}`);
    else if (c.kind === "other") say("INFO", `${name} ${path}: ${r.status}`);
    else {
      problem(
        `${name} ${path}: Fehlerseite (${r.status})`,
        c.detail
          ? `Ursache laut Seite:\n${c.detail.split("\n").map((l) => `             | ${l}`).join("\n")}`
          : c.old
            ? "Das ist noch die alte, englische Fehlerseite: Die neuen Dateien (greendesk-aenderungen*.zip) einspielen und den Server neu starten."
            : "Die Ursache steht im Terminal von npm run dev (und, im Entwicklungsmodus, auf der Seite selbst).",
      );
    }
  }

  section("Ergebnis");
  if (problems.length === 0) {
    console.log("  Keine Probleme gefunden.");
    console.log("  Lädt die App trotzdem nicht: den Text aus dem Terminal von npm run dev und die Adresse im Browser angeben.");
  } else {
    console.log(`  ${problems.length} Problem(e):`);
    problems.forEach((p, i) => console.log(`  ${i + 1}. ${p.title}`));
  }
  return problems.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((n) => process.exit(n > 0 ? 1 : 0));
}
