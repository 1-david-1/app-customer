import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Vertrag: Jede Server-Funktion hat eine Sperre. Firmen-Funktionen verlangen ein Recht der Rolle
 * (requireCompanyPermission), Admin-Funktionen ein Admin-Recht; nur wenige Dateien sind bewusst anders.
 */
const dir = "src/lib";
const files = readdirSync(dir).filter((f) => f.endsWith(".functions.ts"));

const EXCEPTIONS: Record<string, string> = {
  "operator.functions.ts": "requirePlatformPermission",
  "account.functions.ts": "requireSupabaseAuth", // Passwortwechsel beim ersten Login
};

describe("Server-Funktionen sind durch Rechte geschützt", () => {
  it("es gibt Funktionsdateien", () => {
    expect(files.length).toBeGreaterThan(8);
  });

  for (const file of files) {
    const source = readFileSync(`${dir}/${file}`, "utf8");
    const count = source.match(/createServerFn\(/g)?.length ?? 0;
    if (count === 0) continue;

    if (file === "inquiry-public.functions.ts") {
      it(`${file}: öffentliches Formular schreibt nur mit Prüfung, nie mit einer Firmen-Sitzung`, () => {
        expect(source).not.toContain("requireCompanyPermission");
        expect(source).not.toContain("requireOperatorAuth");
      });
      continue;
    }

    const required = EXCEPTIONS[file] ?? "requireCompanyPermission";
    it(`${file}: alle ${count} Funktionen nutzen ${required}`, () => {
      const guarded = source.match(new RegExp(`\\.middleware\\(\\[${required}\\(?`, "g"))?.length ?? 0;
      expect(guarded).toBe(count);
    });
  }

  it("keine Firmen-Funktion benutzt noch die ungeprüfte Sammel-Sperre requireCompanyAuth", () => {
    for (const file of files) {
      expect(readFileSync(`${dir}/${file}`, "utf8"), file).not.toMatch(/\.middleware\(\[requireCompanyAuth\]\)/);
    }
  });

  it("Firmen-Funktionen berühren keine Admin-Rechte und umgekehrt", () => {
    for (const file of files) {
      const s = readFileSync(`${dir}/${file}`, "utf8");
      if (file === "operator.functions.ts") expect(s).not.toContain("requireCompanyPermission");
      else expect(s).not.toContain("requirePlatformPermission");
    }
  });

  it("jede Firmen-Funktion, die Daten liest oder schreibt, filtert zusätzlich auf die eigene Firma", () => {
    const skip = new Set(["operator.functions.ts", "account.functions.ts", "inquiry-public.functions.ts"]);
    for (const file of files.filter((f) => !skip.has(f))) {
      const s = readFileSync(`${dir}/${file}`, "utf8");
      if (!/\.from\("/.test(s)) continue;
      expect(s, file).toContain("companyId");
    }
  });
});
