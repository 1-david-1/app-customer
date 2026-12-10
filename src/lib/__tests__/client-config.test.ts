import { describe, expect, it } from "vitest";
import { clientConfigProblem } from "@/lib/client-config";

const url = "https://abcdefgh.supabase.co";
const key = "sb_publishable_abcdefghijklmnopqrstuvwxyz123456";

describe("clientConfigProblem", () => {
  it("vollständig → kein Problem", () => {
    expect(clientConfigProblem({ url, key })).toBeNull();
  });
  it("beides fehlt → nennt beide Variablen und das Bauen der App", () => {
    const m = clientConfigProblem({});
    expect(m).toContain("VITE_SUPABASE_URL");
    expect(m).toContain("VITE_SUPABASE_PUBLISHABLE_KEY");
    expect(m).toContain("Build");
  });
  it("nur die URL fehlt → nennt nur diese", () => {
    const m = clientConfigProblem({ key });
    expect(m).toContain("VITE_SUPABASE_URL");
    expect(m).not.toContain("VITE_SUPABASE_PUBLISHABLE_KEY");
  });
  it("nur der Schlüssel fehlt → nennt nur diesen", () => {
    const m = clientConfigProblem({ url });
    expect(m).toContain("VITE_SUPABASE_PUBLISHABLE_KEY");
    expect(m).not.toContain("VITE_SUPABASE_URL");
  });
  it("Platzhalter zählen als fehlend", () => {
    expect(clientConfigProblem({ url: "https://placeholder-project.supabase.co", key })).toContain("VITE_SUPABASE_URL");
    expect(clientConfigProblem({ url, key: "placeholder-key" })).toContain("VITE_SUPABASE_PUBLISHABLE_KEY");
    expect(clientConfigProblem({ url: "https://your-project.supabase.co", key })).toContain("VITE_SUPABASE_URL");
  });
  it("die Meldung enthält nie die Werte", () => {
    expect(clientConfigProblem({ url: "https://placeholder-project.supabase.co", key })).not.toContain(key);
  });
});
