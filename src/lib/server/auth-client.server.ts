// Server-only: Supabase-Client mit dem öffentlichen Schlüssel, ohne Sitzung zu speichern.
// Gebraucht, um ein Passwort zu prüfen (Anmeldeversuch) oder eine Passwort-zurücksetzen-Mail auszulösen.
import { createClient } from "@supabase/supabase-js";

function env(key: string): string | undefined {
  return (typeof process !== "undefined" ? process.env[key] : undefined) || undefined;
}

export function publicAuthClient() {
  const url = env("SUPABASE_URL") || env("VITE_SUPABASE_URL") || (import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const key =
    env("SUPABASE_PUBLISHABLE_KEY") ||
    env("VITE_SUPABASE_PUBLISHABLE_KEY") ||
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined);
  if (!url || !key) throw new Error("server_misconfigured: SUPABASE_URL oder SUPABASE_PUBLISHABLE_KEY fehlt.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, storage: undefined } });
}
