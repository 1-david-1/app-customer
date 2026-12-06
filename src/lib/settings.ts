/** Prüfung der Firmen-Einstellungen und der Leistungsliste (reine Funktionen). */
import { cleanText, fail, isEmail, isHttpsUrl, isUuid, type Validation } from "@/lib/validation";

export type CompanySettings = {
  name: string;
  contactEmail: string;
  privacyUrl: string | null;
  imprintUrl: string | null;
  overdueHours: number;
};

function link(v: unknown, label: string): Validation<string | null> {
  const text = cleanText(v);
  if (text === null || text === "") return { ok: true, value: null };
  if (!isHttpsUrl(text)) return fail(`${label}: Bitte eine Adresse mit https:// angeben.`);
  return { ok: true, value: text };
}

export function validateCompanySettings(raw: unknown): Validation<CompanySettings> {
  if (typeof raw !== "object" || raw === null) return fail("Bitte fülle die Einstellungen aus.");
  const r = raw as Record<string, unknown>;
  const name = cleanText(r.name);
  if (!name || name.length > 120) return fail("Bitte gib den Firmennamen an (höchstens 120 Zeichen).");
  const contactEmail = cleanText(r.contactEmail);
  if (!contactEmail || !isEmail(contactEmail)) return fail("Bitte gib eine gültige E-Mail-Adresse der Firma an.");
  const privacyUrl = link(r.privacyUrl, "Datenschutzerklärung");
  if (!privacyUrl.ok) return privacyUrl;
  const imprintUrl = link(r.imprintUrl, "Impressum");
  if (!imprintUrl.ok) return imprintUrl;
  const hours = typeof r.overdueHours === "string" && r.overdueHours.trim() !== "" ? Number(r.overdueHours) : r.overdueHours;
  if (typeof hours !== "number" || !Number.isInteger(hours) || hours < 1 || hours > 168) {
    return fail("„Überfällig nach“ muss eine ganze Zahl von 1 bis 168 Stunden sein.");
  }
  return {
    ok: true,
    value: { name, contactEmail, privacyUrl: privacyUrl.value, imprintUrl: imprintUrl.value, overdueHours: hours },
  };
}

export type ServiceInput = { id?: string; name: string; active: boolean };

export function validateService(raw: unknown): Validation<ServiceInput> {
  if (typeof raw !== "object" || raw === null) return fail("Ungültige Leistung.");
  const r = raw as Record<string, unknown>;
  if (r.id !== undefined && r.id !== null && !isUuid(r.id)) return fail("Ungültige Leistung.");
  const name = cleanText(r.name);
  if (!name) return fail("Bitte gib einen Namen für die Leistung an.");
  if (name.length > 120) return fail("Der Name ist zu lang (höchstens 120 Zeichen).");
  return {
    ok: true,
    value: { ...(isUuid(r.id) ? { id: r.id } : {}), name, active: r.active !== false },
  };
}
