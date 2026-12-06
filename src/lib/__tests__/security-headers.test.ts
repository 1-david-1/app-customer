import { describe, expect, it } from "vitest";
import { isEmbeddablePath, isHttpsRequest, securityHeaders } from "@/lib/security-headers";

const base = { pathname: "/dashboard", isHttps: true, supabaseUrl: "https://abc.supabase.co", reportOnly: false };

describe("securityHeaders", () => {
  it("normale Seiten dürfen nicht in fremde Seiten eingebettet werden", () => {
    const h = securityHeaders(base);
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["X-Frame-Options"]).toBe("DENY");
  });

  it("das öffentliche Anfrage-Formular darf eingebettet werden (iframe auf der Firmen-Website)", () => {
    const h = securityHeaders({ ...base, pathname: "/anfrage/mueller" });
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors *");
    expect(h["Content-Security-Policy"]).not.toContain("frame-ancestors 'none'");
    expect("X-Frame-Options" in h).toBe(false);
  });

  it("nur /anfrage/… ist einbettbar, nicht die Anfragen im Admin-Bereich (/anfragen/…)", () => {
    expect(isEmbeddablePath("/anfrage/mueller")).toBe(true);
    expect(isEmbeddablePath("/anfrage")).toBe(false);
    expect(isEmbeddablePath("/anfragen/123")).toBe(false);
    expect(isEmbeddablePath("/anfragen/neu")).toBe(false);
    expect(securityHeaders({ ...base, pathname: "/anfragen/123" })["X-Frame-Options"]).toBe("DENY");
  });

  it("upgrade-insecure-requests nur bei https (sonst bricht ein lokaler Produktionstest über http)", () => {
    expect(securityHeaders(base)["Content-Security-Policy"]).toContain("upgrade-insecure-requests");
    expect(securityHeaders({ ...base, isHttps: false })["Content-Security-Policy"]).not.toContain("upgrade-insecure-requests");
  });

  it("connect-src enthält die eigene Supabase-Adresse", () => {
    expect(securityHeaders(base)["Content-Security-Policy"]).toContain("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co");
  });

  it("lokales Supabase über http bekommt ws statt wss", () => {
    const csp = securityHeaders({ ...base, supabaseUrl: "http://127.0.0.1:54321" })["Content-Security-Policy"];
    expect(csp).toContain("http://127.0.0.1:54321 ws://127.0.0.1:54321");
  });

  it("ohne gültige Adresse gilt der Platzhalter für gehostetes Supabase", () => {
    for (const url of [undefined, "", "kein url"]) {
      expect(securityHeaders({ ...base, supabaseUrl: url })["Content-Security-Policy"]).toContain(
        "https://*.supabase.co wss://*.supabase.co",
      );
    }
  });

  it("report-only meldet nur, statt zu erzwingen", () => {
    const h = securityHeaders({ ...base, reportOnly: true });
    expect("Content-Security-Policy-Report-Only" in h).toBe(true);
    expect("Content-Security-Policy" in h).toBe(false);
  });

  it("weitere Standard-Header sind gesetzt", () => {
    const h = securityHeaders(base);
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Strict-Transport-Security"]).toContain("max-age=");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Permissions-Policy"]).toContain("camera=()");
  });
});

describe("isHttpsRequest", () => {
  it("erkennt https direkt und hinter einem Proxy", () => {
    expect(isHttpsRequest("https:", null)).toBe(true);
    expect(isHttpsRequest("http:", "https")).toBe(true);
    expect(isHttpsRequest("http:", null)).toBe(false);
    expect(isHttpsRequest("http:", "http")).toBe(false);
  });
});
