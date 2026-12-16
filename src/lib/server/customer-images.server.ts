// Server-only: Referenzbilder von Kunden (privater Bucket „customer-images“).
import { decodeJpegDataUrl } from "@/lib/photos";
import { MAX_CUSTOMER_IMAGES, MAX_CUSTOMER_IMAGE_BYTES } from "@/lib/customers";
import type { DbClient } from "@/lib/server/db";

export const CUSTOMER_IMAGE_BUCKET = "customer-images";
const SEGMENT = /^[A-Za-z0-9-]+$/;

/** Pfad: <company_id>/<customer_id>/<datei>.jpg */
export function customerImagePath(companyId: string, customerId: string, fileId: string): string {
  for (const part of [companyId, customerId, fileId]) if (!SEGMENT.test(part)) throw new Error("Ungültiger Pfadteil für das Bild.");
  return `${companyId}/${customerId}/${fileId}.jpg`;
}

/** Firma aus dem Pfad eines Kundenbildes, oder null, wenn der Pfad nicht passt. */
export function companyFromImagePath(path: string): string | null {
  const parts = path.split("/");
  if (parts.length !== 3) return null;
  const [company, customer, file] = parts;
  return SEGMENT.test(company) && SEGMENT.test(customer) && /^[A-Za-z0-9-]+\.jpg$/.test(file) ? company : null;
}

/** Signierte Links (1 Stunde), nur für Bilder der eigenen Firma. Fehler → keine Bilder statt eines Absturzes. */
export async function signedImageUrls(
  db: DbClient,
  rows: { id: string; storage_path: string; caption: string | null; created_at: string }[],
  companyId: string,
): Promise<{ id: string; caption: string | null; created_at: string; url: string }[]> {
  const own = rows.filter((r) => companyFromImagePath(r.storage_path) === companyId);
  if (own.length === 0) return [];
  const { data, error } = await db.storage.from(CUSTOMER_IMAGE_BUCKET).createSignedUrls(
    own.map((r) => r.storage_path),
    3600,
  );
  if (error || !data) {
    console.error("[customer-images] Links nicht erstellt:", error?.message);
    return [];
  }
  const urlByPath = new Map(data.filter((d) => d.signedUrl && !d.error).map((d) => [d.path as string, d.signedUrl as string]));
  return own.flatMap((r) => {
    const url = urlByPath.get(r.storage_path);
    return url ? [{ id: r.id, caption: r.caption, created_at: r.created_at, url }] : [];
  });
}

export type UploadDeps = { admin: DbClient; companyId: string; customerId: string };

/**
 * Prüft das Bild (JPEG-Kennung, Größe, Anzahl) und speichert es. Der Browser wandelt jedes Bild vorher in ein
 * neu gezeichnetes JPEG um (siehe image-upload.ts); der Server prüft trotzdem selbst, denn er traut dem Browser nicht.
 * Hochgeladen und eingetragen wird mit der Service-Rolle, nachdem der Aufrufer geprüft hat, dass der Kunde zur Firma gehört.
 */
export async function storeCustomerImage(deps: UploadDeps, dataUrl: string, caption: string | null): Promise<{ id: string }> {
  const { admin, companyId, customerId } = deps;
  const bytes = decodeJpegDataUrl(dataUrl);
  if (!bytes) throw new Error("Das Bild ist kein gültiges JPEG.");
  if (bytes.length > MAX_CUSTOMER_IMAGE_BYTES) throw new Error("Das Bild ist zu groß (höchstens 5 MB).");

  const { count, error: countError } = await admin
    .from("customer_images")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("customer_id", customerId);
  if (countError) throw new Error("Das Bild konnte nicht gespeichert werden.");
  if ((count ?? 0) >= MAX_CUSTOMER_IMAGES) throw new Error(`Pro Kunde sind höchstens ${MAX_CUSTOMER_IMAGES} Bilder möglich.`);

  const path = customerImagePath(companyId, customerId, crypto.randomUUID());
  const up = await admin.storage.from(CUSTOMER_IMAGE_BUCKET).upload(path, bytes, { contentType: "image/jpeg", upsert: false });
  if (up.error) throw new Error("Das Bild konnte nicht gespeichert werden.");
  const { data, error } = await admin
    .from("customer_images")
    .insert({ company_id: companyId, customer_id: customerId, storage_path: path, caption })
    .select("id")
    .single();
  if (error || !data) {
    await admin.storage.from(CUSTOMER_IMAGE_BUCKET).remove([path]);
    throw new Error("Das Bild konnte nicht gespeichert werden.");
  }
  return { id: data.id as string };
}

/** Löscht die Dateien; Fehler werden nur protokolliert (die Datenbankzeile ist maßgeblich). */
export async function removeImageFiles(admin: DbClient, paths: string[], companyId: string): Promise<void> {
  const own = paths.filter((p) => companyFromImagePath(p) === companyId);
  if (own.length === 0) return;
  const { error } = await admin.storage.from(CUSTOMER_IMAGE_BUCKET).remove(own);
  if (error) console.error("[customer-images] Dateien nicht gelöscht:", error.message);
}
