/** Reine Logik zur Firmenzuordnung eines angemeldeten Nutzers (ohne Framework, gut testbar). */
import type { CompanyRole } from "@/lib/rbac";

export type { CompanyRole };
export type CompanyStatus = "active" | "suspended";

export type MembershipRow = {
  company_id: string;
  role: CompanyRole;
  /** true, bis der Nutzer nach der ersten Anmeldung ein eigenes Passwort gesetzt hat. */
  must_change_password: boolean;
  companies: { status: CompanyStatus } | null;
};

export class NoCompanyError extends Error {
  code = "NO_COMPANY" as const;
  constructor() {
    super("Der Nutzer gehört zu keiner Firma.");
  }
}

export class CompanySuspendedError extends Error {
  code = "COMPANY_SUSPENDED" as const;
  constructor() {
    super("Die Firma des Nutzers ist gesperrt.");
  }
}

export class PasswordChangeRequiredError extends Error {
  code = "PASSWORD_CHANGE_REQUIRED" as const;
  constructor() {
    super("Bitte lege zuerst ein eigenes Passwort fest.");
  }
}

/**
 * Wählt die aktive Firma des Nutzers. Wirft PasswordChangeRequiredError, NoCompanyError oder CompanySuspendedError.
 * Solange das Startpasswort nicht geändert ist, verbirgt die Datenbank auch die Firma (companies = null); deshalb
 * wird der Passwortwechsel zuerst geprüft.
 */
export function resolveMembership(rows: MembershipRow[]): { companyId: string; role: CompanyRole } {
  if (rows.some((r) => r.must_change_password)) throw new PasswordChangeRequiredError();
  const usable = rows.filter((r) => r.companies !== null);
  if (usable.length === 0) throw new NoCompanyError();
  const active = usable.find((r) => r.companies?.status === "active");
  if (!active) throw new CompanySuspendedError();
  return { companyId: active.company_id, role: active.role };
}

function toStatus(value: unknown): CompanyStatus | null {
  const first = Array.isArray(value) ? value[0] : value;
  const status = (first as { status?: unknown } | null | undefined)?.status;
  return status === "active" || status === "suspended" ? status : null;
}

/** Macht aus der rohen Antwort der Datenbank (companies als Objekt oder Liste) saubere Zeilen. */
export function normalizeMembershipRows(data: unknown): MembershipRow[] {
  if (!Array.isArray(data)) return [];
  const out: MembershipRow[] = [];
  for (const item of data) {
    const r = item as { company_id?: unknown; role?: unknown; must_change_password?: unknown; companies?: unknown };
    if (typeof r?.company_id !== "string" || r.role !== "company_user") continue;
    const status = toStatus(r.companies);
    out.push({
      company_id: r.company_id,
      role: "company_user",
      must_change_password: r.must_change_password === true,
      companies: status ? { status } : null,
    });
  }
  return out;
}

/** Startseite des Plattform-Admins (ohne eigene Firma). */
export const OPERATOR_HOME = "/operator" as const;

/**
 * Der Plattform-Admin hat keine Firma. Alle Firmenseiten (Übersicht, Kunden, Finanzen …) laden für ihn nur Daten,
 * die es nicht gibt: die Abfragen scheitern und die Seite wirkt nach der Anmeldung wie endloses Laden.
 * Liefert das Ziel, wohin er umgeleitet werden muss, oder null, wenn er schon im Admin-Bereich ist.
 */
export function operatorRedirect(pathname: string): typeof OPERATOR_HOME | null {
  const inAdminArea = pathname === OPERATOR_HOME || pathname.startsWith(`${OPERATOR_HOME}/`);
  return inAdminArea ? null : OPERATOR_HOME;
}
