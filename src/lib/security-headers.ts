/** Sicherheits-Header für alle Antworten (reine Logik, ohne Framework – gut testbar). */

const EMBED_PREFIX = "/anfrage/";

/**
 * Nur das öffentliche Anfrage-Formular darf in eine fremde Seite eingebettet werden
 * (iframe auf der Website der Firma). Der Admin-Bereich (/anfragen/…) bleibt gesperrt.
 */
export function isEmbeddablePath(pathname: string): boolean {
  return pathname.startsWith(EMBED_PREFIX) && pathname.length > EMBED_PREFIX.length;
}

/** true bei https, auch hinter einem Proxy (X-Forwarded-Proto). */
export function isHttpsRequest(protocol: string, forwardedProto: string | null): boolean {
  return protocol === "https:" || forwardedProto?.split(",")[0]?.trim() === "https";
}

/** Erlaubte Verbindungsziele zur Supabase-Instanz. Ohne gültige Adresse: gehostetes Supabase (*.supabase.co). */
function supabaseOrigins(raw: string | undefined): string[] {
  try {
    const url = new URL(raw ?? "");
    const ws = url.protocol === "https:" ? "wss:" : "ws:";
    return [url.origin, `${ws}//${url.host}`];
  } catch {
    return ["https://*.supabase.co", "wss://*.supabase.co"];
  }
}

export type SecurityHeaderInput = {
  pathname: string;
  isHttps: boolean;
  supabaseUrl: string | undefined;
  /** true → CSP nur melden statt erzwingen (CSP_MODE=report-only). */
  reportOnly: boolean;
};

export function securityHeaders(i: SecurityHeaderInput): Record<string, string> {
  const embeddable = isEmbeddablePath(i.pathname);
  const csp = [
    "default-src 'self'",
    // TanStack Start (SSR) setzt Inline-Skripte für die Hydration ein -> 'unsafe-inline' nötig.
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    // Bilder: eigene, Daten-URLs (Vorschau) und https-Quellen (signierte Foto-Links aus Supabase Storage).
    "img-src 'self' data: blob: https:",
    `connect-src ${["'self'", ...supabaseOrigins(i.supabaseUrl)].join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    embeddable ? "frame-ancestors *" : "frame-ancestors 'none'",
    // Nur über https: lokal über http würde das alle Dateien der Seite blockieren.
    ...(i.isHttps ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  return {
    [i.reportOnly ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy"]: csp,
    "Strict-Transport-Security": "max-age=31536000",
    "X-Content-Type-Options": "nosniff",
    // X-Frame-Options kann keine fremden Seiten erlauben; beim Formular fällt er deshalb weg.
    ...(embeddable ? {} : { "X-Frame-Options": "DENY" }),
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  };
}
