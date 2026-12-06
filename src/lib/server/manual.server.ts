// Server-only: Anfrage von Hand erfassen (Telefon, WhatsApp, vor Ort).
import { validateInquiryInput } from "@/lib/inquiry-intake";
import type { DbClient } from "@/lib/server/db";
import { saveInquiry } from "@/lib/server/intake.server";

export type ManualResult = { ok: true; inquiryId: string; reference: string } | { ok: false; message: string };

/** Manuell erfasste Anfragen sind nie „zur Prüfung“ und lösen keine E-Mails aus. */
export async function handleManualInquiry(db: DbClient, companyId: string, raw: unknown): Promise<ManualResult> {
  const parsed = validateInquiryInput(typeof raw === "object" && raw !== null ? { ...raw, honeypot: "", photos: [] } : raw);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  try {
    const saved = await saveInquiry(db, companyId, parsed.value, "ok", "manual");
    return { ok: true, inquiryId: saved.inquiryId, reference: saved.reference };
  } catch (e) {
    console.error("[manual]", (e as Error).message);
    return { ok: false, message: "Die Anfrage konnte nicht gespeichert werden. Bitte versuche es noch einmal." };
  }
}
