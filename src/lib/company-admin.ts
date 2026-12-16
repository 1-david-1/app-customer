/** Prüfung für Eingaben des Admins zu Firmen-Datensätzen (reine Funktion, ohne Framework). */
import { cleanText, isUuid } from "@/lib/validation";

export type UpdateCompanyInput = { companyId: string; name: string; contactPerson: string | null; contactPhone: string | null };

/** Ändert nur Felder des Firmen-Datensatzes (Name, Ansprechperson, Telefon). Die Login-E-Mail ändert nur die Firma selbst. */
export function validateUpdateCompany(raw: unknown): UpdateCompanyInput {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isUuid(r.companyId)) throw new Error("Ungültige Firma");
  const name = cleanText(r.name);
  if (!name || name.length > 120) throw new Error("Bitte gib einen Firmennamen an (höchstens 120 Zeichen).");
  const person = cleanText(r.contactPerson) || null;
  const phone = cleanText(r.contactPhone) || null;
  if (person && person.length > 120) throw new Error("Der Name der Ansprechperson ist zu lang (höchstens 120 Zeichen).");
  if (phone && phone.length > 40) throw new Error("Die Telefonnummer ist zu lang (höchstens 40 Zeichen).");
  return { companyId: r.companyId, name, contactPerson: person, contactPhone: phone };
}
