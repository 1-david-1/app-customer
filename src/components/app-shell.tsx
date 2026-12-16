import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BRAND_NAME } from "@/lib/brand";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { getInboxCounts } from "@/lib/inquiries.functions";
import { can, type CompanyPermission, type CompanyRole } from "@/lib/rbac";

type NavItem = { to: string; label: string; permission: CompanyPermission };

/** Menüpunkte der Firma. Ein Punkt erscheint nur, wenn die Rolle das Recht dafür hat (siehe rbac.ts). */
const COMPANY_NAV: NavItem[] = [
  { to: "/dashboard", label: "Übersicht", permission: "company.read" },
  { to: "/posteingang", label: "Posteingang", permission: "orders.read" },
  { to: "/kunden", label: "Kunden", permission: "customers.read" },
  { to: "/mitarbeiter", label: "Mitarbeiter", permission: "employees.read" },
  { to: "/kapazitaet", label: "Kapazität", permission: "capacity.read" },
  { to: "/termine", label: "Termine", permission: "orders.read" },
  { to: "/finanzen", label: "Finanzen", permission: "finance.read" },
  { to: "/einstellungen", label: "Einstellungen", permission: "settings.manage" },
];

/** Rahmen für alle angemeldeten Seiten: Kopfzeile mit Navigation, Inhalt darunter. */
export function AppShell({
  children,
  isOperator,
  hasCompany,
  role,
  locked = false,
}: {
  children: ReactNode;
  isOperator: boolean;
  hasCompany: boolean;
  role: CompanyRole | null;
  /** true: Passwort muss noch geändert werden, dann gibt es keine Navigation. */
  locked?: boolean;
}) {
  const { user, signOut } = useAuth();
  const counts = useQuery({
    queryKey: ["inbox-counts"],
    queryFn: () => getInboxCounts(),
    enabled: hasCompany && !locked,
    refetchInterval: 60_000,
  });
  const badge = (to: string): number => (to === "/posteingang" && counts.data ? counts.data.new + counts.data.needsReview : 0);
  const items: { to: string; label: string }[] = locked
    ? []
    : [
        ...(hasCompany ? COMPANY_NAV.filter((i) => can(role, i.permission)) : []),
        ...(isOperator ? [{ to: "/operator", label: "Admin" }] : []),
      ];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <span className="text-base font-semibold text-primary">{BRAND_NAME}</span>
          <nav aria-label="Hauptnavigation" className="flex flex-wrap gap-1">
            {items.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                activeProps={{ className: "bg-accent text-accent-foreground font-medium" }}
              >
                {item.label}
                {badge(item.to) > 0 && (
                  <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">{badge(item.to)}</span>
                )}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm text-muted-foreground">
            <span className="hidden sm:inline">{user?.email}</span>
            <Button variant="outline" size="sm" onClick={() => signOut().then(() => (window.location.href = "/auth"))}>
              Abmelden
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{children}</main>
    </div>
  );
}
