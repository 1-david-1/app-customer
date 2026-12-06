// Server-only: zeitlich begrenzte Links zu den Fotos einer Anfrage.
import { filterOwnPhotoPaths } from "@/lib/inquiry-detail";
import type { DbClient } from "@/lib/server/db";

/** Signierte Links (1 Stunde) nur für Fotos der eigenen Firma. Fehler → keine Fotos statt eines Absturzes. */
export async function signedPhotoUrls(
  db: DbClient,
  paths: string[],
  companyId: string,
): Promise<{ path: string; url: string }[]> {
  const own = filterOwnPhotoPaths(paths, companyId);
  if (own.length === 0) return [];
  const { data, error } = await db.storage.from("inquiry-photos").createSignedUrls(own, 3600);
  if (error || !data) {
    console.error("[photos] Links nicht erstellt:", error?.message);
    return [];
  }
  return data
    .filter((d) => d.signedUrl && !d.error)
    .map((d) => ({ path: d.path as string, url: d.signedUrl as string }));
}
