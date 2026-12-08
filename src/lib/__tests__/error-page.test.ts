import { describe, expect, it } from "vitest";
import { describeError, renderErrorPage } from "@/lib/error-page";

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

