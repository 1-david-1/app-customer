import { describe, expect, it } from "vitest";
import { describeError, errorPageOptions, renderErrorPage } from "@/lib/error-page";

describe("renderErrorPage", () => {
  it("ist deutsch und enthält keinen englischen Standardtext mehr", () => {
    const html = renderErrorPage();
    expect(html).toContain('lang="de"');
    expect(html).toContain("Diese Seite konnte nicht geladen werden");
    expect(html).not.toContain("Something went wrong");
    expect(html).not.toContain("This page didn't load");
  });
  it("bietet Neu laden und Startseite an", () => {
    const html = renderErrorPage();
    expect(html).toContain("location.reload()");
    expect(html).toContain('href="/"');
  });
  it("nennt in der Entwicklung, wo die Ursache steht, im Betrieb nicht", () => {
    expect(renderErrorPage({ dev: true })).toContain("Terminal");
    expect(renderErrorPage({ dev: false })).not.toContain("Terminal");
    expect(renderErrorPage()).not.toContain("Terminal");
  });
});

describe("Fehlerdetails in der Entwicklung", () => {
  it("zeigt die Ursache nur im Entwicklungsmodus", () => {
    const detail = "Error: relation \"companies\" does not exist";
    expect(renderErrorPage({ dev: true, detail })).toContain("relation");
    expect(renderErrorPage({ dev: false, detail })).not.toContain("relation");
    expect(renderErrorPage({ detail })).not.toContain("relation");
  });
  it("maskiert HTML in der Fehlermeldung", () => {
    const html = renderErrorPage({ dev: true, detail: "<script>alert(1)</script>" });
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("describeError", () => {
  it("Name, Meldung und ein Stück Stacktrace", () => {
    const e = new TypeError("kaputt");
    const text = describeError(e);
    expect(text).toContain("TypeError: kaputt");
    expect(text.split("\n").length).toBeLessThan(10);
  });
  it("Fehler ohne Error-Typ und zirkuläre Objekte werfen nie", () => {
    expect(describeError("nur Text")).toBe("nur Text");
    expect(describeError(null)).toBe("null");
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(typeof describeError(loop)).toBe("string");
  });
  it("Datenbankfehler-Objekte zeigen Code und Meldung", () => {
    expect(describeError({ code: "42P01", message: 'relation "companies" does not exist' })).toContain("42P01");
  });
});

describe("errorPageOptions (Schalter SHOW_ERROR_DETAILS für den Betrieb, z. B. Cloudflare)", () => {
  const boom = new Error("kaputt");
  it("Entwicklung: Details an", () => {
    const o = errorPageOptions({ dev: true, switchValue: undefined }, boom);
    expect(o).toMatchObject({ dev: true, debug: false });
    expect(o.detail).toContain("kaputt");
  });
  it("Betrieb ohne Schalter: nie Details", () => {
    const o = errorPageOptions({ dev: false, switchValue: undefined }, boom);
    expect(o).toEqual({ dev: false, debug: false });
  });
  it("Betrieb mit SHOW_ERROR_DETAILS=1: Details an", () => {
    const o = errorPageOptions({ dev: false, switchValue: "1" }, boom);
    expect(o).toMatchObject({ dev: false, debug: true });
    expect(o.detail).toContain("kaputt");
  });
  it("nur der Wert 1 schaltet ein", () => {
    for (const v of ["true", "0", "", "yes", " 1"]) {
      expect(errorPageOptions({ dev: false, switchValue: v }, boom).debug).toBe(false);
    }
  });
});

describe("renderErrorPage im Debug-Modus", () => {
  it("zeigt die Ursache, nennt den Schalter und warnt vor öffentlicher Sichtbarkeit, aber nicht das Terminal", () => {
    const html = renderErrorPage({ debug: true, detail: "Error: SUPABASE_URL fehlt" });
    expect(html).toContain("SUPABASE_URL fehlt");
    expect(html).toContain("SHOW_ERROR_DETAILS");
    expect(html).toContain("öffentlich");
    expect(html).not.toContain("Terminal");
  });
  it("ohne dev und debug nie Details", () => {
    expect(renderErrorPage({ detail: "geheim" })).not.toContain("geheim");
  });
});

