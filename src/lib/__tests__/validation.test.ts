import { describe, expect, it } from "vitest";
import { cleanText, isEmail, isHttpsUrl, isUuid } from "@/lib/validation";

describe("validation", () => {
  it("isUuid", () => {
    expect(isUuid("10000000-0000-0000-0000-00000000000a")).toBe(true);
    expect(isUuid("kein-uuid")).toBe(false);
    expect(isUuid(5)).toBe(false);
  });
  it("isEmail", () => {
    expect(isEmail("anna.mueller@beispiel.de")).toBe(true);
    expect(isEmail("kein-mail")).toBe(false);
    expect(isEmail("a b@c.de")).toBe(false);
    expect(isEmail("a@" + "x".repeat(260) + ".de")).toBe(false);
  });
  it("isHttpsUrl lehnt javascript: und http: ab", () => {
    expect(isHttpsUrl("https://firma.de/datenschutz")).toBe(true);
    expect(isHttpsUrl("http://firma.de")).toBe(false);
    expect(isHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpsUrl("keine url")).toBe(false);
  });
  it("cleanText trimmt, kürzt nicht und liefert null für Nicht-Text", () => {
    expect(cleanText("  Hallo  ")).toBe("Hallo");
    expect(cleanText(12)).toBeNull();
    expect(cleanText(undefined)).toBeNull();
  });
});
