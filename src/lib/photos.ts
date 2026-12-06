/** Pfade und Prüfung für Anfrage-Fotos. Pfad: <company_id>/<inquiry_id>/<datei>.jpg */

const SEGMENT = /^[A-Za-z0-9-]+$/;

export const JPEG_DATA_PREFIX = "data:image/jpeg;base64,";

export function inquiryPhotoPath(companyId: string, inquiryId: string, fileId: string): string {
  for (const part of [companyId, inquiryId, fileId]) {
    if (!SEGMENT.test(part)) throw new Error("Ungültiger Pfadteil für das Foto.");
  }
  return `${companyId}/${inquiryId}/${fileId}.jpg`;
}

/** Firma aus einem Foto-Pfad, oder null, wenn der Pfad nicht dem Muster entspricht. */
export function companyFromPhotoPath(path: string): string | null {
  const parts = path.split("/");
  if (parts.length !== 3) return null;
  const [company, inquiry, file] = parts;
  if (!SEGMENT.test(company) || !SEGMENT.test(inquiry) || !/^[A-Za-z0-9-]+\.jpg$/.test(file)) return null;
  return company;
}

/** Dekodiert eine JPEG-Daten-URL. Liefert null bei falschem Format, kaputtem Base64 oder fehlender JPEG-Kennung. */
export function decodeJpegDataUrl(dataUrl: string): Uint8Array | null {
  if (!dataUrl.startsWith(JPEG_DATA_PREFIX)) return null;
  let binary: string;
  try {
    binary = atob(dataUrl.slice(JPEG_DATA_PREFIX.length));
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  // JPEG beginnt mit FF D8 FF
  if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  return bytes;
}
