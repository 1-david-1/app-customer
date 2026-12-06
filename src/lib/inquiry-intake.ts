/** Reine Logik für das öffentliche Anfrage-Formular: Prüfung, Einordnung, Referenz. */
import { berlinDateKey } from "@/lib/berlin-time";
import { normalizeEmail } from "@/lib/customers";
import { JPEG_DATA_PREFIX } from "@/lib/photos";
import { cleanText, fail, isEmail, type Validation } from "@/lib/validation";

export { normalizeEmail };

export type ReviewState = "ok" | "needs_review";

export const INQUIRY_LIMITS = {
  name: 120,
  email: 254,
  phone: 40,
  serviceName: 120,
  description: 5000,
  addressText: 200,
  preferredPeriod: 200,
  photos: 3,
  /** Zeichen je Foto als Daten-URL (ca. 2,2 MB Bilddaten). */
  photoDataUrlChars: 3_000_000,
} as const;

export type InquiryInput = {
  name: string;
  email: string;
  phone?: string;
  serviceName?: string;
  description: string;
  addressText?: string;
  postalCode?: string;
  preferredPeriod?: string;
  /** Lockfeld gegen Bots; echte Nutzer lassen es leer. */
  honeypot: string;
  photos: string[];
};

type Optional = { ok: true; value: string | undefined } | { ok: false; message: string };

function optional(v: unknown, max: number, tooLong: string): Optional {
  const text = cleanText(v);
  if (text === null || text === "") return { ok: true, value: undefined };
  if (text.length > max) return { ok: false, message: tooLong };
  return { ok: true, value: text };
}

/** Prüft die Formulareingaben. Wirft nie; liefert eine verständliche Meldung auf Deutsch. */
export function validateInquiryInput(raw: unknown): Validation<InquiryInput> {
  if (typeof raw !== "object" || raw === null) return fail("Bitte fülle das Formular aus.");
  const r = raw as Record<string, unknown>;
  const L = INQUIRY_LIMITS;

  const name = cleanText(r.name);
  if (!name || name.length > L.name) return fail(`Bitte gib deinen Namen an (höchstens ${L.name} Zeichen).`);

  const email = cleanText(r.email);
  if (!email || !isEmail(email)) return fail("Bitte gib eine gültige E-Mail-Adresse an.");

  const description = cleanText(r.description);
  if (!description) return fail("Bitte beschreibe kurz, was gemacht werden soll.");
  if (description.length > L.description) return fail(`Die Beschreibung ist zu lang (höchstens ${L.description} Zeichen).`);

  const phone = optional(r.phone, L.phone, "Die Telefonnummer ist zu lang.");
  if (!phone.ok) return phone;
  const serviceName = optional(r.serviceName, L.serviceName, "Die Leistung ist zu lang beschrieben.");
  if (!serviceName.ok) return serviceName;
  const addressText = optional(r.addressText, L.addressText, "Die Adresse ist zu lang.");
  if (!addressText.ok) return addressText;
  const preferredPeriod = optional(r.preferredPeriod, L.preferredPeriod, "Der Wunschzeitraum ist zu lang.");
  if (!preferredPeriod.ok) return preferredPeriod;

  const postalCode = optional(r.postalCode, 5, "Bitte eine gültige PLZ (5 Ziffern) angeben.");
  if (!postalCode.ok) return postalCode;
  if (postalCode.value !== undefined && !/^\d{5}$/.test(postalCode.value)) {
    return fail("Bitte eine gültige PLZ (5 Ziffern) angeben.");
  }

  let photos: string[] = [];
  if (r.photos !== undefined && r.photos !== null) {
    if (!Array.isArray(r.photos)) return fail("Die Fotos konnten nicht gelesen werden.");
    if (r.photos.length > L.photos) return fail(`Du kannst höchstens ${L.photos} Fotos anhängen.`);
    for (const p of r.photos) {
      if (typeof p !== "string" || !p.startsWith(JPEG_DATA_PREFIX) || p.length > L.photoDataUrlChars) {
        return fail("Ein Foto hat ein ungültiges Format oder ist zu groß.");
      }
    }
    photos = r.photos as string[];
  }

  return {
    ok: true,
    value: {
      name,
      email,
      phone: phone.value,
      serviceName: serviceName.value,
      description,
      addressText: addressText.value,
      postalCode: postalCode.value,
      preferredPeriod: preferredPeriod.value,
      honeypot: typeof r.honeypot === "string" ? r.honeypot.slice(0, 500) : "",
      photos,
    },
  };
}

/** Mehr als so viele Absendungen pro Stunde und IP werden zur Prüfung markiert (nie verworfen). */
export const SOFT_LIMIT_PER_HOUR = 5;

/** Ein gefülltes Lockfeld oder zu viele Absendungen → needs_review. Die Anfrage wird trotzdem gespeichert. */
export function classifySubmission(s: { honeypot: string; withinIpLimit: boolean }): ReviewState {
  return s.honeypot.trim() !== "" || !s.withinIpLimit ? "needs_review" : "ok";
}

const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Kurze Referenz für Kunden und Firma, z. B. "261130-K7QF" (Berliner Datum + 4 Zeichen). */
export function makeReference(now: Date, rand: () => number): string {
  const [y, m, d] = berlinDateKey(now).split("-");
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    const idx = Math.min(Math.floor(rand() * REFERENCE_ALPHABET.length), REFERENCE_ALPHABET.length - 1);
    suffix += REFERENCE_ALPHABET[idx];
  }
  return `${y.slice(2)}${m}${d}-${suffix}`;
}
