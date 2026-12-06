/** Notfall-Seite des Servers, wenn beim Aufbau einer Seite ein Fehler passiert. */
export function renderErrorPage(opts: { dev?: boolean } = {}): string {
  const devHint = opts.dev
    ? `<p class="hint">Entwicklungsmodus: Die genaue Ursache steht im Terminal, in dem <code>npm run dev</code> läuft.</p>`
    : "";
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
