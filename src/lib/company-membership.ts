/** Reine Logik zur Firmenzuordnung eines angemeldeten Nutzers (ohne Framework, gut testbar). */

export type CompanyStatus = "active" | "suspended";
export type CompanyRole = "admin";

export type MembershipRow = {
  company_id: string;
  role: CompanyRole;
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

/** Wählt die aktive Firma des Nutzers. Wirft NoCompanyError oder CompanySuspendedError. */
export function resolveMembership(rows: MembershipRow[]): { companyId: string; role: CompanyRole } {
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
    const r = item as { company_id?: unknown; role?: unknown; companies?: unknown };
    if (typeof r?.company_id !== "string" || r.role !== "admin") continue;
    const status = toStatus(r.companies);
    out.push({ company_id: r.company_id, role: "admin", companies: status ? { status } : null });
  }
  return out;
}
