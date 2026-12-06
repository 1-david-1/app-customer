import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/** Supabase-Client mit den Typen der Anwendungsdatenbank (Nutzer- oder Service-Rolle). */
export type DbClient = SupabaseClient<Database>;
