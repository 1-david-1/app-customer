import { cleanText, fail, isEmail, isUuid, type Validation } from "@/lib/validation";

/** E-Mail-Adressen werden für den Kundenabgleich getrimmt und klein geschrieben. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}


export type CustomerInput = {
  id?: string;
  name: string;
  email: string;
  phone: string | null;
  workDescription: string | null;
};

/** Prüfung für „Kunde anlegen“ und „Kunde bearbeiten“. */
export function validateCustomer(raw: unknown): Validation<CustomerInput> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (r.id !== undefined && r.id !== null && !isUuid(r.id)) return fail("Ungültiger Kunde.");
  const name = cleanText(r.name);
  if (!name) return fail("Bitte gib den Namen des Kunden an.");
  if (name.length > 120) return fail("Der Name ist zu lang (höchstens 120 Zeichen).");
  const email = cleanText(r.email);
  if (!email || !isEmail(email)) return fail("Bitte gib eine gültige E-Mail-Adresse an.");
  const phoneRaw = cleanText(r.phone);
  if (phoneRaw && phoneRaw.length > 40) return fail("Die Telefonnummer ist zu lang (höchstens 40 Zeichen).");
  const work = cleanText(r.workDescription);
  if (work && work.length > 5000) return fail("Die Beschreibung ist zu lang (höchstens 5000 Zeichen).");
  return {
    ok: true,
    value: {
      ...(isUuid(r.id) ? { id: r.id } : {}),
      name,
      email,
      phone: phoneRaw || null,
      workDescription: work || null,
    },
  };
}

/** Prüfung der Nachricht an einen Kunden (Betreff und Text), siehe Kunden-Panel. */
export type CustomerMessageInput = { customerId: string; subject: string; body: string };

export function validateCustomerMessage(raw: unknown): Validation<CustomerMessageInput> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isUuid(r.customerId)) return fail("Ungültiger Kunde.");
  const subject = cleanText(r.subject);
  if (!subject) return fail("Bitte gib einen Betreff an.");
  if (subject.length > 200) return fail("Der Betreff ist zu lang (höchstens 200 Zeichen).");
  const body = cleanText(r.body);
  if (!body) return fail("Bitte schreibe einen Text.");
  if (body.length > 10000) return fail("Der Text ist zu lang (höchstens 10000 Zeichen).");
  return { ok: true, value: { customerId: r.customerId, subject, body } };
}

/** Höchstzahl an Referenzbildern je Kunde und Größe je Bild (nach der Umwandlung in JPEG). */
export const MAX_CUSTOMER_IMAGES = 12;
export const MAX_CUSTOMER_IMAGE_BYTES = 5 * 1024 * 1024;
