import { createMiddleware } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeMembershipRows, resolveMembership } from "@/lib/company-membership";

export {
  CompanySuspendedError,
  NoCompanyError,
  normalizeMembershipRows,
  resolveMembership,
  type MembershipRow,
} from "@/lib/company-membership";

/**
 * Server-Middleware für alle Admin-Server-Funktionen einer Firma.
 * Baut auf requireSupabaseAuth auf und liefert zusätzlich companyId und role.
 * Die eigentliche Trennung erzwingt Row-Level-Security; jede Funktion filtert
 * zusätzlich mit .eq("company_id", context.companyId).
 */
export const requireCompanyAuth = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ next, context }) => {
    const { data, error } = await context.supabase
      .from("company_members")
      .select("company_id, role, companies(status)");
    if (error) throw error;
    const { companyId, role } = resolveMembership(normalizeMembershipRows(data));
    return next({ context: { companyId, role } });
  });
