const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Kurze, lesbare Beschreibung eines Fehlers (Name, Meldung, die ersten Zeilen des Stacktrace).
 * Wirft nie. Nur für den Entwicklungsmodus gedacht: im Betrieb gehören solche Details nicht in den Browser.
 */
export function describeError(error: unknown): string {
  try {
    if (error instanceof Error) {
      const stack = (error.stack ?? "").split("\n").slice(1, 7).join("\n");
      return `${error.name}: ${error.message}${stack ? `\n${stack}` : ""}`;
    }
    if (error !== null && typeof error === "object") {
      const e = error as { code?: unknown; message?: unknown };
      if (typeof e.message === "string") return `${typeof e.code === "string" ? `[${e.code}] ` : ""}${e.message}`;
      return JSON.stringify(error);
    }
    return String(error);
  } catch {
    return "Unbekannter Fehler (nicht darstellbar)";
  }
}

/**
 * Optionen für die Notfall-Seite. Details (Ursache) gibt es nur in der Entwicklung (dev) oder, wenn im Betrieb
 * bewusst die Umgebungsvariable SHOW_ERROR_DETAILS=1 gesetzt wurde (debug). Sonst nie.
 */
export function errorPageOptions(
  env: { dev: boolean; switchValue: string | undefined },
  error: unknown,
): { dev: boolean; debug: boolean; detail?: string } {
  const debug = !env.dev && env.switchValue === "1";
  return env.dev || debug ? { dev: env.dev, debug, detail: describeError(error) } : { dev: env.dev, debug };
}

/** Notfall-Seite des Servers, wenn beim Aufbau einer Seite ein Fehler passiert. */
export function renderErrorPage(opts: { dev?: boolean; debug?: boolean; detail?: string } = {}): string {
  const hint = opts.dev
    ? `<p class="hint">Entwicklungsmodus: Die Ursache steht hier und im Terminal, in dem <code>npm run dev</code> läuft.</p>`
    : opts.debug
      ? `<p class="hint">Fehlerdetails sind eingeschaltet (SHOW_ERROR_DETAILS=1) und öffentlich sichtbar. Nach der Fehlersuche bitte wieder ausschalten.</p>`
      : "";
  const devHint = hint + ((opts.dev || opts.debug) && opts.detail ? `<pre class="detail">${escapeHtml(opts.detail)}</pre>` : "");
  return `<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <title>Diese Seite konnte nicht geladen werden</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body { font: 15px/1.5 system-ui, -apple-system, sans-serif; background: #fafafa; color: #111; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1.5rem; }
      .card { max-width: 28rem; width: 100%; text-align: center; padding: 2rem; }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
      p { color: #4b5563; margin: 0 0 1.5rem; }
      .hint { font-size: 0.875rem; background: #fffbeb; color: #92400e; border: 1px solid #fcd34d; border-radius: 0.375rem; padding: 0.5rem 0.75rem; text-align: left; }
      .detail { text-align: left; font-size: 0.75rem; background: #fef2f2; color: #7f1d1d; border: 1px solid #fecaca; border-radius: 0.375rem; padding: 0.75rem; overflow: auto; white-space: pre-wrap; margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; }
      a, button { padding: 0.5rem 1rem; border-radius: 0.375rem; font: inherit; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: #111; color: #fff; }
      .secondary { background: #fff; color: #111; border-color: #d1d5db; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Diese Seite konnte nicht geladen werden</h1>
      <p>Auf unserer Seite ist ein Fehler aufgetreten. Bitte lade die Seite neu oder gehe zur Startseite.</p>
      ${devHint}
      <div class="actions">
        <button class="primary" onclick="location.reload()">Neu laden</button>
        <a class="secondary" href="/">Zur Startseite</a>
      </div>
    </div>
  </body>
</html>`;
}
