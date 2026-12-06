import { describe, expect, it } from "vitest";
import { slugify, uniqueSlug } from "@/lib/slug";

describe("slugify", () => {
  it("Umlaute, Sonderzeichen und Leerzeichen", () => {
    expect(slugify("Gärtnerei Müller & Söhne GmbH")).toBe("gaertnerei-mueller-soehne-gmbh");
  });
  it("ß und Akzente", () => {
    expect(slugify("Groß-Gärten Café")).toBe("gross-gaerten-cafe");
  });
  it("leer oder nur Sonderzeichen → firma", () => {
    expect(slugify("")).toBe("firma");
    expect(slugify("  !!! ")).toBe("firma");
  });
  it("höchstens 40 Zeichen, ohne Bindestrich am Ende", () => {
    const s = slugify("Sehr lange Gartenbau und Landschaftspflege Gesellschaft mit beschränkter Haftung");
    expect(s.length).toBeLessThan(41);
    expect(s.endsWith("-")).toBe(false);
  });
  it("Ergebnis passt zur Regel der Datenbank", () => {
    for (const n of ["A", "9 Gärten", "Müller--Söhne", "-x-"]) {
      expect(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slugify(n))).toBe(true);
    }
  });
});

describe("uniqueSlug", () => {
  it("freier Name bleibt", () => {
    expect(uniqueSlug("mueller", new Set())).toBe("mueller");
  });
  it("zählt hoch, bis ein Name frei ist", () => {
    expect(uniqueSlug("mueller", new Set(["mueller", "mueller-2"]))).toBe("mueller-3");
  });
});
