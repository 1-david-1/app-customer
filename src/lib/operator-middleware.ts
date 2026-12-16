import { createMiddleware } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { can, type PlatformPermission, type PlatformRole } from "@/lib/rbac";

/**
 * Nur für den Admin der Plattform: prüft, ob der angemeldete Nutzer in platform_operators steht und
 * seine Rolle das Recht hat. Der Admin bekommt ausschließlich Firmen-Rechte (siehe rbac.ts).
 * (Die Tabelle erlaubt jedem Nutzer nur, die eigene Zeile zu lesen.)
 */
export function requirePlatformPermission(permission: PlatformPermission) {
  return createMiddleware({ type: "function" })
    .middleware([requireSupabaseAuth])
    .server(async ({ next, context }) => {
      const { data, error } = await context.supabase.from("platform_operators").select("role").maybeSingle();
      if (error || !data) throw new Error("FORBIDDEN");
      if (!can(data.role as PlatformRole, permission)) throw new Error("FORBIDDEN");
      // Auch der Admin muss ein eigenes Passwort haben, bevor er etwas darf (die Datenbank prüft es ebenfalls).
      const { data: pending } = await context.supabase.rpc("password_change_pending");
      if (pending === true) throw new Error("FORBIDDEN");
      return next();
    });
}

/** Schreibweise von früher: Admin mit Recht, Firmen zu verwalten. */
export const requireOperatorAuth = requirePlatformPermission("companies.manage");
