import { describe, expect, it } from "vitest";
import { buildEmbedSnippet, buildFormUrl } from "@/lib/embed";

describe("embed", () => {
  it("buildFormUrl entfernt doppelten Schrägstrich", () => {
    expect(buildFormUrl("https://x.de/", "mueller")).toBe("https://x.de/anfrage/mueller");
    expect(buildFormUrl("https://x.de", "mueller")).toBe("https://x.de/anfrage/mueller");
  });
  it("Snippet enthält die Formular-Adresse und einen title", () => {
    const s = buildEmbedSnippet("https://x.de", "mueller");
    expect(s).toContain("https://x.de/anfrage/mueller");
    expect(s).toContain("title=");
    expect(s.startsWith("<iframe")).toBe(true);
    expect(s.endsWith("</iframe>")).toBe(true);
  });
  it("Anführungszeichen in der Adresse brechen das Attribut nicht auf", () => {
    const s = buildEmbedSnippet('https://x.de" onload="boese()', "mueller");
    expect(s).not.toContain('onload="boese()');
    expect(s).toContain("&quot;");
  });
});
