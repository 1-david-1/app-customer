import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app-shell";
import {
  CompanySuspendedError,
  NoCompanyError,
  normalizeMembershipRows,
  resolveMembership,
} from "@/lib/company-membership";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });

    // Betreiber ohne eigene Firma dürfen in den Betreiber-Bereich.
    const { data: operatorRow } = await supabase.from("platform_operators").select("user_id").maybeSingle();
    const isOperator = !!operatorRow;

    const { data: rows, error: membershipError } = await supabase
      .from("company_members")
      .select("company_id, role, companies(status)");
    if (membershipError) throw membershipError;

    try {
      const { companyId } = resolveMembership(normalizeMembershipRows(rows));
      return { user: data.user, isOperator, companyId };
    } catch (e) {
      if (e instanceof NoCompanyError && isOperator) return { user: data.user, isOperator, companyId: null };
      if (e instanceof NoCompanyError) throw redirect({ to: "/kein-zugang", search: { grund: "keine-firma" } });
      if (e instanceof CompanySuspendedError) throw redirect({ to: "/kein-zugang", search: { grund: "gesperrt" } });
      throw e;
    }
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { isOperator, companyId } = Route.useRouteContext();
  return (
    <AppShell isOperator={isOperator} hasCompany={companyId !== null}>
      <Outlet />
    </AppShell>
  );
}
