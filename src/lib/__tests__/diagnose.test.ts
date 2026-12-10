import { describe, expect, it } from "vitest";
import { checkEnv as checkEnvTs } from "@/lib/server/env-check";

// Das Diagnose-Programm ist reines Node-JavaScript (läuft ohne die App); der Pfad steht in einer Variable,
// damit der Typprüfer die Datei nicht einbinden will.
const path = "../../../scripts/diagnose.mjs";
const load = async (): Promise<any> => import(/* @vite-ignore */ path);

describe("parseEnvFile", () => {
  it("liest Werte, Anführungszeichen, Kommentare und leere Werte", async () => {
    const { parseEnvFile } = await load();
    const env = parseEnvFile(
      ['# Kommentar', '', 'A=1', 'B = zwei ', 'C="mit Leerzeichen"', "D='einfach'", 'E=', 'export F=exportiert', 'G=wert # Kommentar', 'KAPUTT'].join("\r\n"),
    );
    expect(env).toEqual({ A: "1", B: "zwei", C: "mit Leerzeichen", D: "einfach", E: "", F: "exportiert", G: "wert" });
  });
  it("Anführungszeichen schützen ein #", async () => {
    const { parseEnvFile } = await load();
    expect(parseEnvFile('X="a # b"')).toEqual({ X: "a # b" });
  });
});

describe("checkEnv (Diagnose) stimmt mit der App überein", () => {
  const good = {
    VITE_SUPABASE_URL: "https://abcdefgh.supabase.co",
    VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnopqrstuvwxyz123456",
    SUPABASE_SERVICE_ROLE_KEY: "sb_secret_abcdefghijklmnopqrstuvwxyz123456",
    RESEND_API_KEY: "re_abcdefghijklmnopqrstuvwxyz",
    PUBLIC_SITE_URL: "https://anfragen.example.de",
    CRON_SECRET: "ein-langes-zufaelliges-geheimnis-123",
  };
  const cases: Record<string, Record<string, string>> = {
    "alles gut": good,
    leer: {},
    "nur URL ohne VITE": { SUPABASE_URL: good.VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: good.VITE_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY: good.SUPABASE_SERVICE_ROLE_KEY },
    Platzhalter: {
      VITE_SUPABASE_URL: "https://your-project.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_your_key_here",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_your_secret_here",
      RESEND_API_KEY: "re_your_api_key_here",
      CRON_SECRET: "ein-langes-zufaelliges-geheimnis",
    },
    "zu kurzer Dienstschlüssel": { ...good, SUPABASE_SERVICE_ROLE_KEY: "kurz" },
  };
  for (const [name, env] of Object.entries(cases)) {
    it(name, async () => {
      const { checkEnv } = await load();
      expect(checkEnv(env)).toEqual(checkEnvTs(env));
    });
  }
});

describe("nodeVersionOk", () => {
  it("ab 20.19 und ab 22.12", async () => {
    const { nodeVersionOk } = await load();
    expect(nodeVersionOk("20.19.0")).toBe(true);
    expect(nodeVersionOk("20.18.9")).toBe(false);
    expect(nodeVersionOk("22.12.0")).toBe(true);
    expect(nodeVersionOk("22.11.5")).toBe(false);
    expect(nodeVersionOk("24.1.0")).toBe(true);
    expect(nodeVersionOk("18.20.0")).toBe(false);
    expect(nodeVersionOk("21.7.0")).toBe(false);
  });
});

describe("isLtsNode", () => {
  it("gerade Hauptversionen sind Langzeitversionen, ungerade nicht", async () => {
    const { isLtsNode } = await load();
    expect(isLtsNode("22.12.0")).toBe(true);
    expect(isLtsNode("20.19.0")).toBe(true);
    expect(isLtsNode("25.2.1")).toBe(false);
    expect(isLtsNode("23.1.0")).toBe(false);
  });
});

describe("Seiten beurteilen", () => {
  it("erkennt die deutsche Notfall-Seite und liest die Ursache aus", async () => {
    const { classifyPage } = await load();
    const body =
      '<h1>Diese Seite konnte nicht geladen werden</h1><pre class="detail">Error: relation &quot;companies&quot; does not exist\n    at x &lt;anonymous&gt;</pre>';
    const r = classifyPage(500, body);
    expect(r.kind).toBe("fallback");
    expect(r.old).toBe(false);
    expect(r.detail).toBe('Error: relation "companies" does not exist\n    at x <anonymous>');
  });
  it("erkennt die alte englische Notfall-Seite (alte Version läuft noch)", async () => {
    const { classifyPage } = await load();
    const r = classifyPage(500, "<h1>This page didn't load</h1>");
    expect(r.kind).toBe("fallback");
    expect(r.old).toBe(true);
    expect(r.detail).toBeNull();
  });
  it("Fehler einer einzelnen Seite, normale Seite, Weiterleitung, sonstiges", async () => {
    const { classifyPage } = await load();
    expect(classifyPage(500, "<h1>Die Seite konnte nicht geladen werden</h1>").kind).toBe("route-error");
    expect(classifyPage(200, "<html>ok</html>").kind).toBe("ok");
    expect(classifyPage(302, "").kind).toBe("redirect");
    expect(classifyPage(500, '{"unhandled":true}').kind).toBe("server-error");
    expect(classifyPage(404, "nicht da").kind).toBe("other");
  });
});

describe("Datenbank-Antworten deuten", () => {
  it("Erfolg", async () => {
    const { interpretRest } = await load();
    expect(interpretRest(200, "[]").ok).toBe(true);
  });
  it("fehlende Tabelle (auch im Schema-Cache)", async () => {
    const { interpretRest } = await load();
    const a = interpretRest(404, JSON.stringify({ code: "PGRST205", message: "Could not find the table 'public.companies' in the schema cache" }));
    expect(a.ok).toBe(false);
    expect(a.advice).toContain("Migrationen");
    expect(interpretRest(404, JSON.stringify({ code: "42P01", message: 'relation "x" does not exist' })).advice).toContain("Migrationen");
  });
  it("abgelehnter Schlüssel", async () => {
    const { interpretRest } = await load();
    expect(interpretRest(401, JSON.stringify({ message: "Invalid API key" })).advice).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(interpretRest(403, "").advice).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });
  it("sonstige Fehler nennen Status und Meldung", async () => {
    const { interpretRest } = await load();
    const a = interpretRest(500, JSON.stringify({ message: "kaputt" }));
    expect(a.ok).toBe(false);
    expect(a.advice).toContain("500");
    expect(a.advice).toContain("kaputt");
  });
});

describe("Aufruf-Schutz", () => {
  it("das Einbinden startet die Diagnose nicht von selbst", async () => {
    const mod = await load();
    expect(typeof mod.main).toBe("function");
  });
});
