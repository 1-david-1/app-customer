import { createFileRoute } from "@tanstack/react-router";
import { BRAND_NAME } from "@/lib/brand";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";

type Search = { grund: "keine-firma" | "gesperrt" };

export const Route = createFileRoute("/kein-zugang")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    grund: search.grund === "gesperrt" ? "gesperrt" : "keine-firma",
  }),
  component: KeinZugang,
});

function KeinZugang() {
  const { grund } = Route.useSearch();
  const { signOut } = useAuth();
  const gesperrt = grund === "gesperrt";
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold text-foreground">
          {gesperrt ? "Zugang gesperrt" : "Noch kein Zugang"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {gesperrt
            ? "Der Zugang deiner Firma ist derzeit gesperrt. Bitte wende dich an den Betreiber von " + BRAND_NAME + "."
            : "Dein Benutzerkonto ist noch keiner Firma zugeordnet. Bitte öffne den Einladungs-Link aus deiner E-Mail erneut oder wende dich an den Betreiber von " +
              BRAND_NAME +
              "."}
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Button variant="outline" onClick={() => signOut().then(() => (window.location.href = "/auth"))}>
            Abmelden
          </Button>
        </div>
      </div>
    </main>
  );
}
