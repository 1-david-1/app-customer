import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { BRAND_NAME, BRAND_TAGLINE } from "@/lib/brand";
import { clientConfigProblem } from "@/lib/client-config";
import { passwordProblem } from "@/lib/password";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Mode = "login" | "forgot" | "set-password";

export const Route = createFileRoute("/auth")({
  // Einladungs- und Zurücksetzen-Links führen auf /auth?passwort=neu. Das Zeichen steht in der Adresse selbst,
  // weil das Supabase-Skript die Token-Angaben nach dem Lesen aus der Adresse entfernt.
  validateSearch: (search: Record<string, unknown>): { passwort?: "neu" } =>
    search.passwort === "neu" ? { passwort: "neu" } : {},
  component: AuthPage,
});

/** Anmeldung, „Passwort vergessen“ und Passwort setzen nach einem Link. Es gibt keine offene Registrierung. */
function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { user, loading: authLoading } = useAuth();
  const [mode, setMode] = useState<Mode>(search.passwort === "neu" ? "set-password" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Einladungs- und Passwort-Zurücksetzen-Links bringen ein Token im Adressfragment mit.
  useEffect(() => {
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    if (/type=(invite|recovery)/.test(hash)) setMode("set-password");
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setMode("set-password");
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!authLoading && user && mode !== "set-password") navigate({ to: "/dashboard" });
  }, [authLoading, user, mode, navigate]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) setError("E-Mail oder Passwort stimmt nicht.");
        // Nach der Anmeldung prüft die Seite noch Zugang und Firma. Das dauert einen Moment: Bis die Übersicht
        // da ist, bleibt der Button gesperrt und zeigt „Wird angemeldet …“, damit niemand ein zweites Mal klickt.
        else await navigate({ to: "/dashboard" });
      } else if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth?passwort=neu`,
        });
        if (error) setError("Die E-Mail konnte nicht gesendet werden. Bitte versuche es später noch einmal.");
        else setInfo("Wenn die Adresse bekannt ist, haben wir dir einen Link zum Zurücksetzen geschickt.");
      } else {
        const problem = passwordProblem(password);
        if (problem) {
          setError(problem);
        } else {
          const { error } = await supabase.auth.updateUser({ password });
          if (error) setError("Das Passwort konnte nicht gespeichert werden. Bitte versuche es noch einmal.");
          else {
            window.history.replaceState(null, "", window.location.pathname);
            navigate({ to: "/dashboard" });
          }
        }
      }
    } finally {
      setBusy(false);
    }
  }

  const linkExpired = mode === "set-password" && !authLoading && !user;
  // Fehlen die VITE_-Angaben beim Bauen, kann der Browser Supabase nicht erreichen: das soll sofort sichtbar sein.
  const configProblem = clientConfigProblem({
    url: import.meta.env.VITE_SUPABASE_URL,
    key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  });
  const title = mode === "login" ? "Anmelden" : mode === "forgot" ? "Passwort vergessen" : "Passwort festlegen";

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-card p-6">
        <div>
          <p className="text-sm font-semibold text-primary">{BRAND_NAME}</p>
          <h1 className="text-xl font-semibold text-foreground">{title}</h1>
          <p className="text-sm text-muted-foreground">{BRAND_TAGLINE}</p>
        </div>

        {configProblem && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            {configProblem}
          </p>
        )}
        {linkExpired && (
          <p role="alert" className="text-sm text-destructive">
            Dieser Link ist abgelaufen oder wurde schon benutzt. Bitte fordere über „Passwort vergessen“ einen neuen an.
          </p>
        )}
        {mode !== "set-password" && (
          <div className="space-y-1.5">
            <Label htmlFor="email">E-Mail</Label>
            <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        )}
        {mode !== "forgot" && (
          <div className="space-y-1.5">
            <Label htmlFor="password">{mode === "set-password" ? "Neues Passwort" : "Passwort"}</Label>
            <Input
              id="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {info && <p role="status" className="text-sm text-muted-foreground">{info}</p>}

        <Button type="submit" className="w-full" disabled={busy || linkExpired}>
          {busy
            ? mode === "login"
              ? "Wird angemeldet …"
              : "Bitte warten …"
            : mode === "login"
              ? "Anmelden"
              : mode === "forgot"
                ? "Link senden"
                : "Passwort speichern"}
        </Button>

        {mode === "login" && (
          <button type="button" className="w-full text-center text-sm text-muted-foreground underline" onClick={() => setMode("forgot")}>
            Passwort vergessen?
          </button>
        )}
        {(mode === "forgot" || linkExpired) && (
          <button type="button" className="w-full text-center text-sm text-muted-foreground underline" onClick={() => setMode(linkExpired ? "forgot" : "login")}>
            {linkExpired ? "Neuen Link anfordern" : "Zurück zur Anmeldung"}
          </button>
        )}
        {mode === "login" && (
          <p className="text-center text-xs text-muted-foreground">
            Den Zugang richtet der Admin ein. Beim ersten Login legst du ein eigenes Passwort fest.
          </p>
        )}
      </form>
    </main>
  );
}
