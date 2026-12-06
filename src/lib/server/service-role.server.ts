// Server-only: prüft, dass der Admin-Client wirklich mit dem Service-Role-Schlüssel arbeitet.
// Ohne gültigen SUPABASE_SERVICE_ROLE_KEY liefern Admin-Abfragen leere Ergebnisse oder Fehler;
// diese Prüfung macht die Ursache sichtbar.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

let verified = false;

export class ServerMisconfiguredError extends Error {
  constructor(detail?: string) {
    super(
      `server_misconfigured: Der Server hat keinen gültigen Service-Role-Schlüssel (SUPABASE_SERVICE_ROLE_KEY fehlt oder ist ungültig).${detail ? ` Ursache: ${detail}` : ""}`,
    );
  }
}

export async function assertServiceRole(): Promise<void> {
  if (verified) return;
  try {
    const { error } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1 });
    if (error) throw error;
    verified = true;
  } catch (e) {
    console.error("[service-role] Admin-Zugriff nicht möglich:", (e as Error)?.message);
    throw new ServerMisconfiguredError((e as Error)?.message);
  }
}
