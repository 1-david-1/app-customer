import { describe, expect, it } from "vitest";
import { renderErrorPage } from "@/lib/error-page";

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
