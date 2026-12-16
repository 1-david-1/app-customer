/** Wird gezeigt, wenn eine Seite (z. B. direkt nach der Anmeldung) länger als einen kurzen Moment lädt. */
export function PendingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <p role="status" className="text-sm text-muted-foreground">
        Wird geladen …
      </p>
    </div>
  );
}
