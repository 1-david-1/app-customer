import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changeInitialPassword } from "@/lib/account.functions";
import { passwordProblem } from "@/lib/password";

export const Route = createFileRoute("/_authenticated/passwort-aendern")({
  component: PasswortAendern,
});

/**
 * Erster Login: Das Startpasswort vom Admin muss sofort durch ein eigenes ersetzt werden.
 * Bis dahin sind alle anderen Seiten und Daten gesperrt (Weiterleitung, Server und Datenbank).
 * Das neue Passwort sieht und speichert der Admin nie.
 */
function PasswortAendern() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = passwordProblem(next, current);
    if (problem) return setError(problem);
    if (next !== repeat) return setError("Die beiden neuen Passwörter sind nicht gleich.");
    setBusy(true);
    try {
      await changeInitialPassword({ data: { currentPassword: current, newPassword: next } });
      toast.success("Dein Passwort wurde gespeichert.");
      // Vollständig neu laden, damit Menü und Daten mit dem freigeschalteten Zugang geladen werden.
      window.location.href = "/dashboard";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Das Passwort konnte nicht geändert werden.");
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-4 py-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Eigenes Passwort festlegen</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Du hast dich mit dem Startpasswort angemeldet, das dir der Admin gegeben hat. Lege jetzt ein eigenes Passwort fest.
          Danach kennt nur noch du es. Der Admin kann es weder sehen noch abrufen.
        </p>
      </div>
      <form onSubmit={onSubmit} className="space-y-4 rounded-lg border border-border bg-card p-5">
        <div className="space-y-1.5">
          <Label htmlFor="pw-current">Bisheriges Passwort (Startpasswort)</Label>
          <Input id="pw-current" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw-new">Neues Passwort</Label>
          <Input id="pw-new" type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} />
          <p className="text-xs text-muted-foreground">Mindestens 10 Zeichen. Es muss sich vom Startpasswort unterscheiden.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw-repeat">Neues Passwort wiederholen</Label>
          <Input id="pw-repeat" type="password" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Wird gespeichert …" : "Passwort speichern"}
        </Button>
      </form>
      <p className="text-center text-xs text-muted-foreground">
        Hast du über „Passwort vergessen“ schon ein Passwort festgelegt? Gib es oben als bisheriges Passwort ein und wähle ein anderes.
      </p>
    </div>
  );
}
