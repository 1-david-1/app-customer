/**
 * Rollen und Rechte. Rechte hängen an Rollen, nie an einzelnen Nutzern.
 * Maßgeblich ist die Datenbank (Tabelle role_permissions, Policies mit has_company_permission). Diese Liste spiegelt
 * die Tabelle für schnelle, verständliche Fehlermeldungen im Server und für das Ausblenden von Menüpunkten.
 * rbac.test.ts prüft, dass beide übereinstimmen.
 */

export const PLATFORM_PERMISSIONS = ["companies.read", "companies.create", "companies.manage"] as const;

export const COMPANY_PERMISSIONS = [
  "company.read",
  "settings.manage",
  "dashboard.customize",
  "customers.read",
  "customers.write",
  "categories.manage",
  "orders.read",
  "orders.write",
  "employees.read",
  "employees.write",
  "capacity.read",
  "finance.read",
  "finance.write",
  "messages.read",
  "messages.send",
  "audit.read",
] as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];
export type CompanyPermission = (typeof COMPANY_PERMISSIONS)[number];
export type Permission = PlatformPermission | CompanyPermission;

/** Admin der Plattform: nur Firmen-Datensätze. Kein einziges Recht auf Kunden, Mitarbeiter, Aufträge oder Finanzen. */
export type PlatformRole = "platform_admin";
/** Firmenbenutzer: alles in der eigenen Firma. */
export type CompanyRole = "company_user";
export type Role = PlatformRole | CompanyRole;

export const ROLE_LABEL_DE: Record<Role, string> = {
  platform_admin: "Admin",
  company_user: "Firmenbenutzer",
};

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  platform_admin: PLATFORM_PERMISSIONS,
  company_user: COMPANY_PERMISSIONS,
};

export function can(role: Role | null | undefined, permission: Permission): boolean {
  return !!role && ROLE_PERMISSIONS[role].includes(permission);
}

export class ForbiddenError extends Error {
  code = "FORBIDDEN" as const;
  constructor(permission: Permission) {
    super(`Dafür fehlt dir die Berechtigung (${permission}).`);
  }
}
