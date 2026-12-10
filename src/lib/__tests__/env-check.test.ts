import { describe, expect, it } from "vitest";
import { checkEnv, describeEnvProblems, mergeBuildEnv } from "@/lib/server/env-check";

const good = {
  VITE_SUPABASE_URL: "https://abcdefgh.supabase.co",
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnopqrstuvwxyz123456",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_abcdefghijklmnopqrstuvwxyz123456",
  RESEND_API_KEY: "re_abcdefghijklmnopqrstuvwxyz",
  PUBLIC_SITE_URL: "https://anfragen.example.de",
  CRON_SECRET: "ein-langes-zufaelliges-geheimnis-123",
};

describe("checkEnv", () => {
  it("vollständige Einrichtung → keine Probleme", () => {
    expect(checkEnv(good)).toEqual({ missing: [], placeholders: [], optionalMissing: [] });
    expect(describeEnvProblems(checkEnv(good))).toEqual([]);
  });

  it("leere Umgebung → alle Pflichtwerte fehlen, die optionalen werden getrennt genannt", () => {
    const r = checkEnv({});
    expect(r.missing).toEqual(["SUPABASE_URL (oder VITE_SUPABASE_URL)", "VITE_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY"]);
    expect(r.optionalMissing).toEqual(["RESEND_API_KEY", "PUBLIC_SITE_URL", "CRON_SECRET"]);
  });

  it("SUPABASE_URL ohne VITE_-Präfix genügt", () => {
    const { VITE_SUPABASE_URL: _drop, ...rest } = good;
    expect(checkEnv({ ...rest, SUPABASE_URL: "https://abcdefgh.supabase.co" }).missing).toEqual([]);
  });

  it("Platzhalter aus .env.example werden erkannt", () => {
    const r = checkEnv({
      ...good,
      VITE_SUPABASE_URL: "https://your-project.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_your_key_here",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_your_secret_here",
      RESEND_API_KEY: "re_your_api_key_here",
    });
    expect(r.placeholders).toEqual([
      "SUPABASE_URL (oder VITE_SUPABASE_URL)",
      "VITE_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "RESEND_API_KEY",
    ]);
  });

  it("die Meldungen nennen Namen, aber nie Werte", () => {
    const lines = describeEnvProblems(checkEnv({ SUPABASE_SERVICE_ROLE_KEY: "sb_secret_your_secret_here" }));
    const text = lines.join("\n");
    expect(text).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(text).not.toContain("sb_secret_your_secret_here");
    expect(text).toContain(".env");
  });
});

describe("mergeBuildEnv", () => {
  it("ergänzt beim Bauen eingesetzte VITE_-Werte, damit sie nicht fälschlich als fehlend gelten", () => {
    const merged = mergeBuildEnv(
      { SUPABASE_SERVICE_ROLE_KEY: "sb_secret_abcdefghijklmnopqrstuvwxyz123456" },
      { VITE_SUPABASE_URL: "https://abcdefgh.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnopqrstuvwxyz123456" },
    );
    expect(checkEnv(merged).missing).toEqual([]);
  });
  it("Laufzeit-Variablen haben Vorrang", () => {
    expect(mergeBuildEnv({ VITE_SUPABASE_URL: "laufzeit" }, { VITE_SUPABASE_URL: "build" }).VITE_SUPABASE_URL).toBe("laufzeit");
  });
  it("leere Eingaben werfen nicht", () => {
    expect(mergeBuildEnv({}, undefined)).toEqual({});
  });
});

