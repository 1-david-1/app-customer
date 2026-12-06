import { describe, expect, it } from "vitest";
import {
  INQUIRY_LIMITS,
  classifySubmission,
  makeReference,
  normalizeEmail,
  validateInquiryInput,
} from "@/lib/inquiry-intake";
import { companyFromPhotoPath, decodeJpegDataUrl, inquiryPhotoPath } from "@/lib/photos";

const valid = {
  name: "Anna Müller-Lüdenscheidt",
  email: "anna@beispiel.de",
  description: "Die Hecke vorne muss geschnitten werden.",
};
// 3 Bytes eines JPEG-Kopfes (FF D8 FF) als Base64
const JPEG_URL = "data:image/jpeg;base64," + btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 1, 2));

describe("classifySubmission", () => {
  it("gefülltes Lockfeld → needs_review", () => {
    expect(classifySubmission({ honeypot: "x", withinIpLimit: true })).toBe("needs_review");
  });
  it("Limit überschritten → needs_review", () => {
    expect(classifySubmission({ honeypot: "", withinIpLimit: false })).toBe("needs_review");
  });
  it("sauber → ok", () => {
    expect(classifySubmission({ honeypot: "", withinIpLimit: true })).toBe("ok");
  });
});

describe("validateInquiryInput", () => {
  it("nimmt nur Pflichtfelder (ohne Telefon, Foto, Adresse)", () => {
    const r = validateInquiryInput(valid);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.phone).toBeUndefined();
      expect(r.value.photos).toEqual([]);
      expect(r.value.honeypot).toBe("");
    }
  });
  it("nimmt Umlaute und Emoji und trimmt", () => {
    const r = validateInquiryInput({ ...valid, name: "  Jörg Weiß 🌿 ", description: "  Größe: 10 m²  " });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.name).toBe("Jörg Weiß 🌿");
      expect(r.value.description).toBe("Größe: 10 m²");
    }
  });
  it("lehnt leere Beschreibung ab", () => {
    expect(validateInquiryInput({ ...valid, description: "   " }).ok).toBe(false);
  });
  it("lehnt kaputte E-Mail ab", () => {
    expect(validateInquiryInput({ ...valid, email: "kein-mail" }).ok).toBe(false);
  });
  it("lehnt zu lange Eingaben ab", () => {
    expect(validateInquiryInput({ ...valid, name: "x".repeat(INQUIRY_LIMITS.name + 1) }).ok).toBe(false);
    expect(validateInquiryInput({ ...valid, description: "x".repeat(INQUIRY_LIMITS.description + 1) }).ok).toBe(false);
    expect(validateInquiryInput({ ...valid, description: "x".repeat(INQUIRY_LIMITS.description) }).ok).toBe(true);
  });
  it("PLZ nur mit 5 Ziffern", () => {
    expect(validateInquiryInput({ ...valid, postalCode: "79098" }).ok).toBe(true);
    expect(validateInquiryInput({ ...valid, postalCode: "7909" }).ok).toBe(false);
  });
  it("höchstens 3 Fotos, nur JPEG-Daten-URLs", () => {
    expect(validateInquiryInput({ ...valid, photos: [JPEG_URL, JPEG_URL, JPEG_URL] }).ok).toBe(true);
    expect(validateInquiryInput({ ...valid, photos: [JPEG_URL, JPEG_URL, JPEG_URL, JPEG_URL] }).ok).toBe(false);
    expect(validateInquiryInput({ ...valid, photos: ["http://boese.de/x.jpg"] }).ok).toBe(false);
    expect(validateInquiryInput({ ...valid, photos: ["data:image/png;base64,AAAA"] }).ok).toBe(false);
  });
  it("Nicht-Objekt → ungültig, nie ein Wurf", () => {
    expect(validateInquiryInput(null).ok).toBe(false);
    expect(validateInquiryInput("text").ok).toBe(false);
  });
  it("Lockfeld wird übernommen, aber nie abgelehnt", () => {
    const r = validateInquiryInput({ ...valid, honeypot: "http://spam.example" });
    expect(r.ok && r.value.honeypot).toBe("http://spam.example");
  });
});

describe("Hilfsfunktionen", () => {
  it("normalizeEmail", () => {
    // Review Focus 2
    expect(normalizeEmail("  A@X.de ")).toBe("a@x.de");
  });
  it("makeReference: Berliner Datum + 4 Zeichen", () => {
    expect(makeReference(new Date("2026-12-01T10:00:00Z"), () => 0)).toBe("261201-AAAA");
    expect(makeReference(new Date("2026-12-01T10:00:00Z"), () => 0.99)).toBe("261201-9999");
  });
  it("makeReference nutzt den Berliner Tag, nicht UTC", () => {
    expect(makeReference(new Date("2026-11-30T23:30:00Z"), () => 0)).toBe("261201-AAAA");
  });
  it("Foto-Pfad beginnt mit der Firma", () => {
    expect(inquiryPhotoPath("c1", "i1", "f1")).toBe("c1/i1/f1.jpg");
    expect(companyFromPhotoPath("c1/i1/f1.jpg")).toBe("c1");
    expect(companyFromPhotoPath("../x")).toBeNull();
    expect(companyFromPhotoPath("")).toBeNull();
  });
  it("Foto-Pfad lehnt unsichere Teile ab", () => {
    expect(() => inquiryPhotoPath("c1", "../i1", "f1")).toThrow();
    expect(() => inquiryPhotoPath("c1/x", "i1", "f1")).toThrow();
  });
  it("decodeJpegDataUrl: JPEG ok, anderes Format und kaputtes Base64 → null", () => {
    expect(decodeJpegDataUrl(JPEG_URL)?.length).toBe(6);
    expect(decodeJpegDataUrl("data:image/jpeg;base64," + btoa("kein jpeg"))).toBeNull();
    expect(decodeJpegDataUrl("data:image/jpeg;base64,%%%")).toBeNull();
  });
});
