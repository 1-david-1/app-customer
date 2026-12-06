/** Reine Logik für die Detailseite einer Anfrage: Prüfung, Antworttext, Fotos, Zeitleiste. */
import { companyFromPhotoPath } from "@/lib/photos";
import { STATUS_LABEL_DE } from "@/lib/inquiry-status";
import type { InquiryStatus } from "@/lib/inquiry-types";
import { cleanText, fail, isUuid, type Validation } from "@/lib/validation";

export type ReplyInput = { inquiryId: string; subject: string; body: string };
export type NoteInput = { inquiryId: string; text: string };

export function validateReply(raw: unknown): Validation<ReplyInput> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isUuid(r.inquiryId)) return fail("Ungültige Anfrage.");
  const subject = cleanText(r.subject);
  if (!subject) return fail("Bitte gib einen Betreff an.");
  if (subject.length > 200) return fail("Der Betreff ist zu lang (höchstens 200 Zeichen).");
  const body = cleanText(r.body);
  if (!body) return fail("Bitte schreibe einen Text.");
  if (body.length > 10000) return fail("Der Text ist zu lang (höchstens 10000 Zeichen).");
  return { ok: true, value: { inquiryId: r.inquiryId, subject, body } };
}

export function validateNote(raw: unknown): Validation<NoteInput> {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (!isUuid(r.inquiryId)) return fail("Ungültige Anfrage.");
  const text = cleanText(r.text);
  if (!text) return fail("Bitte schreibe eine Notiz.");
  if (text.length > 5000) return fail("Die Notiz ist zu lang (höchstens 5000 Zeichen).");
  return { ok: true, value: { inquiryId: r.inquiryId, text } };
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Macht aus dem getippten Antworttext sicheres HTML: Zeichen maskieren, Zeilenumbrüche als <br>. */
export function replyToHtml(body: string): string {
  const escaped = body.replace(/[&<>"']/g, (c) => ESCAPES[c]);
  return `<p>${escaped.replace(/\r\n|\r|\n/g, "<br>")}</p>`;
}

/** Lässt nur Foto-Pfade durch, die zur eigenen Firma gehören (zusätzlich zur Zugriffsregel in der Datenbank). */
export function filterOwnPhotoPaths(paths: string[], companyId: string): string[] {
  return paths.filter((p) => companyFromPhotoPath(p) === companyId);
}

const label = (s: unknown): string => STATUS_LABEL_DE[s as InquiryStatus] ?? String(s);

/** Kurzbeschreibung eines Zeitleisten-Ereignisses auf Deutsch. */
export function describeEvent(type: string, payload: Record<string, unknown>): string {
  switch (type) {
    case "created": {
      const base = payload.source === "manual" ? "Anfrage von Hand erfasst" : "Anfrage über das Formular eingegangen";
      return payload.review_state === "needs_review" ? `${base} (zur Prüfung markiert)` : base;
    }
    case "status_changed":
      return `Status geändert: ${label(payload.from)} → ${label(payload.to)}`;
    case "note":
      return `Notiz: ${String(payload.text ?? "")}`;
    case "customer_reply":
      return `Antwort des Kunden: ${String(payload.text ?? "")}`;
    case "email_sent":
      return `E-Mail an den Kunden gesendet: ${String(payload.subject ?? "")}`;
    case "email_failed":
      return "Eine E-Mail konnte nicht zugestellt werden";
    case "photo_failed":
      return "Ein Foto konnte nicht gespeichert werden";
    case "duplicate_linked":
      return "Mit einer früheren Anfrage derselben Person verknüpft";
    case "archived":
      return "Archiviert";
    case "trashed":
      return "In den Papierkorb verschoben";
    case "restored":
      return "Wiederhergestellt";
    case "review_accepted":
      return "Als echte Anfrage übernommen";
    case "appointment_created":
      return "Termin angelegt";
    case "appointment_deleted":
      return "Termin gelöscht";
    default:
      return type;
  }
}
