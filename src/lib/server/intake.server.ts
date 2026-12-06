// Server-only: Eine Anfrage entgegennehmen. Reihenfolge ist Gesetz: ZUERST speichern,
// danach Fotos, Doppelte, E-Mails. Alles nach dem Speichern darf scheitern, ohne die Anfrage zu gefährden.
import { classifySubmission, makeReference, validateInquiryInput, type InquiryInput, type ReviewState } from "@/lib/inquiry-intake";
import { decodeJpegDataUrl, inquiryPhotoPath } from "@/lib/photos";
import { findOrCreateCustomer } from "@/lib/server/customers.server";
import type { DbClient } from "@/lib/server/db";
import { emailTemplate, escapeHtml, getSiteUrl } from "@/lib/server/email.server";
import { enqueueEmail } from "@/lib/server/outbox.server";

export class IntakeSaveError extends Error {
  constructor(detail: string) {
    super(`Anfrage konnte nicht gespeichert werden: ${detail}`);
  }
}

export type CompanyInfo = { id: string; name: string; contactEmail: string };
export type SavedInquiry = { inquiryId: string; reference: string; customerId: string; reviewState: ReviewState };

const MAX_REFERENCE_TRIES = 3;
const DUPLICATE_WINDOW_DAYS = 14;
const OPEN_STATUSES = ["new", "in_progress", "offer_sent", "appointment_set"];

/** Speichert Kunde, Anfrage und Ereignis „created“. Wirft IntakeSaveError, wenn die Anfrage nicht gespeichert werden konnte. */
export async function saveInquiry(
  db: DbClient,
  companyId: string,
  input: InquiryInput,
  reviewState: ReviewState,
  source: "form" | "manual" = "form",
  opts: { now?: () => Date; rand?: () => number } = {},
): Promise<SavedInquiry> {
  const now = opts.now ?? (() => new Date());
  const rand = opts.rand ?? Math.random;
  try {
    const customerId = await findOrCreateCustomer(db, companyId, {
      name: input.name,
      email: input.email,
      phone: input.phone,
    });

    let inquiryId: string | null = null;
    let reference = "";
    for (let attempt = 0; attempt < MAX_REFERENCE_TRIES && !inquiryId; attempt++) {
      reference = makeReference(now(), rand);
      const { data, error } = await db
        .from("inquiries")
        .insert({
          company_id: companyId,
          customer_id: customerId,
          reference,
          source,
          service_name: input.serviceName ?? null,
          description: input.description,
          address_text: input.addressText ?? null,
          postal_code: input.postalCode ?? null,
          preferred_period: input.preferredPeriod ?? null,
          review_state: reviewState,
        })
        .select("id")
        .single();
      if (!error && data) inquiryId = data.id as string;
      else if (error?.code !== "23505") throw new Error(error?.message ?? "keine Antwort");
    }
    if (!inquiryId) throw new Error("Keine freie Referenz gefunden");

    // Das Ereignis ist nur für die Zeitleiste; sein Fehlen darf die gespeicherte Anfrage nicht ungültig machen.
    const { error: eventError } = await db.from("inquiry_events").insert({
      company_id: companyId,
      inquiry_id: inquiryId,
      type: "created",
      payload: { source, review_state: reviewState },
    });
    if (eventError) console.error("[intake] Ereignis 'created' nicht gespeichert:", eventError.message);

    return { inquiryId, reference, customerId, reviewState };
  } catch (e) {
    throw new IntakeSaveError(e instanceof Error ? e.message : String(e));
  }
}

async function logEvent(
  db: DbClient,
  companyId: string,
  inquiryId: string,
  type: string,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    const { error } = await db.from("inquiry_events").insert({ company_id: companyId, inquiry_id: inquiryId, type, payload });
    if (error) console.error(`[intake] Ereignis '${type}' nicht gespeichert:`, error.message);
  } catch (e) {
    console.error(`[intake] Ereignis '${type}' nicht gespeichert:`, (e as Error).message);
  }
}

const row = (label: string, value: string | undefined) =>
  value ? `<tr><td style="padding:2px 12px 2px 0;color:#6b7280;">${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>` : "";

/**
 * Alles nach dem Speichern: Fotos, Doppelte verknüpfen, E-Mails einreihen. Wirft nie.
 * Liefert, ob eine Bestätigung an den Kunden eingereiht wurde (damit die Seite nichts Falsches verspricht).
 */
export async function afterSave(
  db: DbClient,
  company: CompanyInfo,
  saved: SavedInquiry,
  input: InquiryInput,
  opts: { now?: () => Date } = {},
): Promise<{ confirmationQueued: boolean }> {
  const now = opts.now ?? (() => new Date());

  // 1. Fotos
  for (const [index, url] of input.photos.entries()) {
    try {
      const bytes = decodeJpegDataUrl(url);
      if (!bytes) throw new Error("kein gültiges JPEG");
      const path = inquiryPhotoPath(company.id, saved.inquiryId, crypto.randomUUID());
      const up = await db.storage.from("inquiry-photos").upload(path, bytes, { contentType: "image/jpeg", upsert: false });
      if (up.error) throw new Error(up.error.message);
      const ins = await db
        .from("inquiry_photos")
        .insert({ company_id: company.id, inquiry_id: saved.inquiryId, storage_path: path });
      if (ins.error) throw new Error(ins.error.message);
    } catch (e) {
      await logEvent(db, company.id, saved.inquiryId, "photo_failed", { index, error: (e as Error).message });
    }
  }

  // 2. Doppelte verknüpfen (beide Anfragen bleiben sichtbar)
  try {
    const since = new Date(now().getTime() - DUPLICATE_WINDOW_DAYS * 86_400_000).toISOString();
    const { data: older } = await db
      .from("inquiries")
      .select("id")
      .eq("company_id", company.id)
      .eq("customer_id", saved.customerId)
      .is("deleted_at", null)
      .in("status", OPEN_STATUSES)
      .neq("id", saved.inquiryId)
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (older) {
      const { error } = await db
        .from("inquiries")
        .update({ duplicate_of: older.id })
        .eq("id", saved.inquiryId)
        .eq("company_id", company.id);
      if (error) throw new Error(error.message);
      await logEvent(db, company.id, saved.inquiryId, "duplicate_linked", { duplicate_of: older.id });
    }
  } catch (e) {
    console.error("[intake] Doppelte nicht verknüpft:", (e as Error).message);
  }

  // 3. E-Mails einreihen
  const flagged = saved.reviewState === "needs_review";
  let confirmationQueued = false;
  if (!flagged) {
    try {
      await enqueueEmail(db, {
        companyId: company.id,
        inquiryId: saved.inquiryId,
        to: input.email,
        subject: `Ihre Anfrage bei ${company.name} (Nr. ${saved.reference})`,
        html: emailTemplate({
          heading: "Ihre Anfrage ist angekommen",
          bodyHtml: `<p>Guten Tag ${escapeHtml(input.name)},</p><p>vielen Dank für Ihre Anfrage bei ${escapeHtml(company.name)}. Wir melden uns bei Ihnen.</p><p>Ihre Referenz: <strong>${escapeHtml(saved.reference)}</strong></p>`,
          footerNote: "Bitte antworten Sie direkt auf diese E-Mail, wenn Sie etwas ergänzen möchten.",
        }),
        replyTo: company.contactEmail,
      }, now());
      confirmationQueued = true;
    } catch (e) {
      console.error("[intake] Bestätigung nicht eingereiht:", (e as Error).message);
    }
  }
  try {
    const description = input.description.length > 500 ? `${input.description.slice(0, 500)} …` : input.description;
    await enqueueEmail(db, {
      companyId: company.id,
      inquiryId: saved.inquiryId,
      to: company.contactEmail,
      subject: `Neue Anfrage ${saved.reference}${flagged ? " (zur Prüfung)" : ""}`,
      html: emailTemplate({
        heading: flagged ? "Neue Anfrage zur Prüfung" : "Neue Anfrage",
        bodyHtml:
          `<table role="presentation" cellspacing="0" cellpadding="0">` +
          row("Referenz", saved.reference) +
          row("Name", input.name) +
          row("E-Mail", input.email) +
          row("Telefon", input.phone) +
          row("Leistung", input.serviceName) +
          row("Adresse", [input.addressText, input.postalCode].filter(Boolean).join(", ") || undefined) +
          row("Wunschzeitraum", input.preferredPeriod) +
          `</table><p style="white-space:pre-wrap;">${escapeHtml(description)}</p>` +
          (flagged
            ? `<p style="color:#b45309;">Diese Anfrage wurde automatisch zur Prüfung markiert, ist aber gespeichert.</p>`
            : ""),
        button: { label: "Anfrage öffnen", url: `${getSiteUrl()}/anfragen/${saved.inquiryId}` },
      }),
    }, now());
  } catch (e) {
    console.error("[intake] Hinweis an die Firma nicht eingereiht:", (e as Error).message);
  }
  return { confirmationQueued };
}

export type SubmitDeps = {
  db: DbClient;
  getCompanyBySlug(slug: string): Promise<(CompanyInfo & { status: "active" | "suspended" }) | null>;
  withinIpLimit(): Promise<boolean>;
  /** Stößt nach dem Speichern den Versand der eingereihten E-Mails an. Darf scheitern, ohne dass die Anfrage leidet. */
  flushOutbox?: () => Promise<void>;
};

export type SubmitResult =
  | { ok: true; reference: string; confirmation: boolean }
  | { ok: false; code: "not_found" | "closed" | "invalid" | "save_failed"; message: string };

const SAVE_FAILED_MESSAGE =
  "Deine Anfrage konnte leider nicht gespeichert werden. Bitte versuche es gleich noch einmal. Deine Eingaben bleiben erhalten.";

/** Kern des öffentlichen Formulars. „ok“ gibt es erst nach erfolgreichem Speichern. */
export async function handleSubmit(deps: SubmitDeps, slug: string, raw: unknown): Promise<SubmitResult> {
  let company: Awaited<ReturnType<SubmitDeps["getCompanyBySlug"]>>;
  try {
    company = await deps.getCompanyBySlug(slug);
  } catch (e) {
    console.error("[intake] Firma konnte nicht gelesen werden:", (e as Error).message);
    return { ok: false, code: "save_failed", message: SAVE_FAILED_MESSAGE };
  }
  if (!company) return { ok: false, code: "not_found", message: "Dieses Formular gibt es nicht." };
  if (company.status !== "active") {
    return {
      ok: false,
      code: "closed",
      message: "Dieses Formular nimmt gerade keine Anfragen an. Bitte wende dich direkt an die Firma.",
    };
  }

  const parsed = validateInquiryInput(raw);
  if (!parsed.ok) return { ok: false, code: "invalid", message: parsed.message };

  const withinIpLimit = await deps.withinIpLimit();
  const reviewState = classifySubmission({ honeypot: parsed.value.honeypot, withinIpLimit });

  let saved: SavedInquiry;
  try {
    saved = await saveInquiry(deps.db, company.id, parsed.value, reviewState);
  } catch (e) {
    console.error("[intake]", (e as Error).message);
    return { ok: false, code: "save_failed", message: SAVE_FAILED_MESSAGE };
  }

  const after = await afterSave(
    deps.db,
    { id: company.id, name: company.name, contactEmail: company.contactEmail },
    saved,
    parsed.value,
  );
  try {
    await deps.flushOutbox?.();
  } catch (e) {
    console.error("[intake] Sofortversand nicht möglich:", (e as Error).message);
  }
  return { ok: true, reference: saved.reference, confirmation: after.confirmationQueued };
}
