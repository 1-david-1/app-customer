import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { srcFiles } from "./helpers/src-files";

const ALLOWED_PUBLIC_ROUTES = [
  "__root.tsx",
  "anfrage.$slug.tsx",
  "api",
  "auth.tsx",
  "datenschutz.tsx",
  "impressum.tsx",
  "index.tsx",
  "kein-zugang.tsx",
];

describe("Öffentliche Seiten", () => {
  it("öffentlich bleiben nur die erlaubten Seiten", () => {
    const found = readdirSync("src/routes").filter((f) => f !== "_authenticated" && f !== "README.md");
    expect([...found].sort()).toEqual([...ALLOWED_PUBLIC_ROUTES].sort());
  });
  it("die Startseite ist nur eine Weiterleitung, keine Landingpage", () => {
    const src = readFileSync("src/routes/index.tsx", "utf8");
    expect(src).toContain("redirect(");
    expect(src).not.toContain("<h1");
    expect(src).not.toContain("component:");
  });
  it("Datenschutz und Impressum tragen den Hinweis auf die Anwaltsprüfung", () => {
    expect(readFileSync("src/components/legal-page.tsx", "utf8")).toContain("Anwalt");
    for (const f of ["datenschutz", "impressum"]) {
      expect(readFileSync(`src/routes/${f}.tsx`, "utf8")).toContain("LegalPage");
    }
  });
  it("jede Seite unter _authenticated liegt hinter dem Schutz der Gruppe (route.tsx vorhanden)", () => {
    expect(existsSync("src/routes/_authenticated/route.tsx")).toBe(true);
  });
});

describe("Server und Browser bleiben getrennt", () => {
  const staticServerImport = /^import(?!\s+type)[^;]*from\s+["']@\/(lib\/server\/|integrations\/supabase\/client\.server)/m;

  it("*.functions.ts importieren Server-Module nur dynamisch oder als Typ", () => {
    const offenders = srcFiles("src/lib")
      .filter((f) => f.endsWith(".functions.ts"))
      .filter((f) => staticServerImport.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
  it("Seiten und Komponenten importieren nie Server-Module", () => {
    const offenders = [...srcFiles("src/routes"), ...srcFiles("src/components")]
      .filter((f) => f.endsWith(".tsx") || f.endsWith(".ts"))
      .filter((f) => /from\s+["']@\/(lib\/server\/|integrations\/supabase\/client\.server)/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("Warteschlange", () => {
  it("sendReply schreibt mit der Service-Rolle (Nutzer dürfen email_outbox nicht beschreiben) und versendet sofort", () => {
    const src = readFileSync("src/lib/inquiry-detail.functions.ts", "utf8");
    const start = src.indexOf("export const sendReply");
    const block = src.slice(start, src.indexOf("export const addCustomerReply"));
    expect(start).toBeGreaterThan(-1);
    expect(block).toContain("db: supabaseAdmin");
    expect(block).not.toContain("db: supabase as never");
    expect(block).toContain("flushOutboxSafely");
  });
  it("das öffentliche Formular stößt nach dem Speichern den Versand an", () => {
    expect(readFileSync("src/lib/inquiry-public.functions.ts", "utf8")).toContain("flushOutbox:");
  });
  it("kein Seitencode schreibt direkt in die Warteschlange", () => {
    const offenders = [...srcFiles("src/routes"), ...srcFiles("src/components")]
      .filter((f) => /from\(["']email_outbox["']\)\s*\.(insert|update|delete)/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("Einrichtung", () => {
  const env = readFileSync(".env.example", "utf8");
  it(".env.example nennt alle Variablen, die der Code braucht", () => {
    for (const key of [
      "SUPABASE_URL",
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "VITE_SUPABASE_URL",
      "VITE_SUPABASE_PUBLISHABLE_KEY",
      "RESEND_API_KEY",
      "EMAIL_FROM_ADDRESS",
      "PUBLIC_SITE_URL",
      "CRON_SECRET",
    ]) {
      expect(env).toContain(`${key}=`);
    }
  });
  it(".env.example enthält keine echten Zugangsdaten oder Reste des Originals", () => {
    expect(/inbox-elevate|david@|GreenMatch/i.test(env)).toBe(false);
  });
  it("README beschreibt Cron-Aufruf, ersten Betreiber und Anwaltsprüfung", () => {
    const readme = readFileSync("README.md", "utf8");
    expect(readme).toContain("/api/cron/run");
    expect(readme).toContain("platform_operators");
    expect(readme).toContain("Anwalt");
  });
});

describe("Migrationen", () => {
  it("Dateinamen sind aufsteigend und eindeutig", () => {
    const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql"));
    expect(files).toEqual([...files].sort());
    expect(new Set(files.map((f) => f.slice(0, 14))).size).toBe(files.length);
  });
  it("jede SQL-Testdatei liegt in supabase/tests", () => {
    expect(readdirSync("supabase/tests").filter((f) => /^\d\d_.*\.sql$/.test(f)).length).toBeGreaterThan(1);
    expect(statSync(join("supabase", "tests", "run.sh")).isFile()).toBe(true);
  });
});
