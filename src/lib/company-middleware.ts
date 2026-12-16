import { createMiddleware } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeMembershipRows, resolveMembership } from "@/lib/company-membership";
import { can, ForbiddenError, type CompanyPermission } from "@/lib/rbac";

export {
  CompanySuspendedError,
  NoCompanyError,
  PasswordChangeRequiredError,
  normalizeMembershipRows,
  resolveMembership,
  type MembershipRow,
} from "@/lib/company-membership";

/**
 * Server-Middleware für alle Server-Funktionen einer Firma.
 * Baut auf requireSupabaseAuth auf und liefert zusätzlich companyId und role.
 * Wer das Startpasswort noch nicht geändert hat, kommt hier nicht durch (PasswordChangeRequiredError).
 * Die eigentliche Trennung erzwingt Row-Level-Security; jede Funktion filtert zusätzlich mit
 * .eq("company_id", context.companyId).
 */
export const requireCompanyAuth = createMiddleware({ type: "function" })
  .middleware([requireSupabaseAuth])
  .server(async ({ next, context }) => {
    const { data, error } = await context.supabase
      .from("company_members")
      .select("company_id, role, must_change_password, companies(status)");
    if (error) throw error;
    const { companyId, role } = resolveMembership(normalizeMembershipRows(data));
    return next({ context: { companyId, role } });
  });

/**
 * Wie requireCompanyAuth, prüft zusätzlich das Recht der Rolle (siehe rbac.ts). Das ist die schnelle, verständliche
 * Sperre im Server; die Datenbank erzwingt dasselbe Recht noch einmal per Row-Level-Security.
 */
export function requireCompanyPermission(permission: CompanyPermission) {
  return createMiddleware({ type: "function" })
    .middleware([requireCompanyAuth])
    .server(async ({ next, context }) => {
      if (!can(context.role, permission)) throw new ForbiddenError(permission);
      return next();
    });
}
