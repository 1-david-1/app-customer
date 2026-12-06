import { createMiddleware } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Nur für den Betreiber der Plattform: prüft, ob der angemeldete Nutzer in platform_operators steht.
 * (Die Tabelle erlaubt jedem Nutzer nur, die eigene Zeile zu lesen.)
 */
export const requireOperatorAuth = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ next, context }) => {
    const { data, error } = await context.supabase.from("platform_operators").select("user_id").maybeSingle();
    if (error || !data) throw new Error("FORBIDDEN");
    return next();
  });
