import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app-shell";
import {
  CompanySuspendedError,
  NoCompanyError,
  normalizeMembershipRows,
  resolveMembership,
} from "@/lib/company-membership";
import type { CompanyRole } from "@/lib/rbac";

const PASSWORD_PAGE = "/passwort-aendern";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });

    // Admin der Plattform (ohne eigene Firma) dürfen in den Admin-Bereich.
    const { data: operatorRow } = await supabase.from("platform_operators").select("user_id").maybeSingle();
    const isOperator = !!operatorRow;

    const { data: rows, error: membershipError } = await supabase
      .from("company_members")
      .select("company_id, role, must_change_password, companies(status)");
    if (membershipError) throw membershipError;
    const members = normalizeMembershipRows(rows);

    // Erster Login: Bis das Startpasswort ersetzt ist, ist nur die Seite zum Passwortwechsel erreichbar.
    // Das ist die Bequemlichkeit für den Nutzer; gesperrt wird zusätzlich im Server und in der Datenbank.
    const mustChangePassword = members.some((m) => m.must_change_password);
    if (mustChangePassword) {
      if (location.pathname !== PASSWORD_PAGE) throw redirect({ to: PASSWORD_PAGE });
      return { user: data.user, isOperator: false, companyId: null, role: null as CompanyRole | null, mustChangePassword: true };
    }
    if (location.pathname === PASSWORD_PAGE) throw redirect({ to: "/dashboard" });

    try {
      const { companyId, role } = resolveMembership(members);
      return { user: data.user, isOperator, companyId, role: role as CompanyRole | null, mustChangePassword: false };
    } catch (e) {
      if (e instanceof NoCompanyError && isOperator) {
        return { user: data.user, isOperator, companyId: null, role: null as CompanyRole | null, mustChangePassword: false };
      }
      if (e instanceof NoCompanyError) throw redirect({ to: "/kein-zugang", search: { grund: "keine-firma" } });
      if (e instanceof CompanySuspendedError) throw redirect({ to: "/kein-zugang", search: { grund: "gesperrt" } });
      throw e;
    }
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { isOperator, companyId, role, mustChangePassword } = Route.useRouteContext();
  return (
    <AppShell isOperator={isOperator} hasCompany={companyId !== null} role={role} locked={mustChangePassword}>
      <Outlet />
    </AppShell>
  );
}
