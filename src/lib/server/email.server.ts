// Server-only: E-Mail-Versand über Resend (https://resend.com).
// Nur aus Server-Funktionen importieren (am besten per dynamischem `await import(...)`).
import { BRAND_NAME } from "@/lib/brand";

function getEnv(key: string): string | undefined {
  const fromProcess = typeof process !== "undefined" ? process.env[key] : undefined;
  const fromVite = (import.meta as { env?: Record<string, string | undefined> }).env?.[key];
  return fromProcess || fromVite || undefined;
}

/** Öffentliche Adresse der App für Links in E-Mails. PUBLIC_SITE_URL muss in Produktion gesetzt sein. */
export function getSiteUrl(): string {
  const configured = getEnv("PUBLIC_SITE_URL")?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  console.warn("[email] PUBLIC_SITE_URL fehlt – Links in E-Mails zeigen auf http://localhost:3000.");
  return "http://localhost:3000";
}

/** HTML-Escaping für alles, was Nutzer eingeben und das in E-Mails landet. */
export function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Betreffzeilen dürfen keine Zeilenumbrüche enthalten (Header-Injection) und bleiben kurz. */
export function sanitizeSubject(value: string): string {
  return String(value).replace(/[\r\n\u2028\u2029]+/g, " ").trim().slice(0, 200);
}

export type SendEmailInput = { to: string; subject: string; html: string; replyTo?: string | null };
export type SendEmailResult = { ok: true } | { ok: false; error: string; status?: number };

/**
 * Versendet eine E-Mail über die Resend-API. Wirft absichtlich nie:
 * Fehlt der Schlüssel oder lehnt Resend ab, kommt { ok: false, error }.
 * Fehlt der Schlüssel, beginnt der Fehler mit "not_configured".
 */
export async function sendEmail({ to, subject: rawSubject, html, replyTo }: SendEmailInput): Promise<SendEmailResult> {
  const subject = sanitizeSubject(rawSubject);
  const apiKey = getEnv("RESEND_API_KEY");
  if (!apiKey) {
    const error = "not_configured: RESEND_API_KEY fehlt in der Server-Umgebung. Ohne ihn werden keine E-Mails versendet.";
    console.warn(`[email] ${error} Betreff: "${subject}"`);
    return { ok: false, error };
  }

  const from = getEnv("EMAIL_FROM_ADDRESS") || `${BRAND_NAME} <onboarding@resend.dev>`;
  const reply_to = replyTo || getEnv("EMAIL_REPLY_TO");

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html, ...(reply_to ? { reply_to } : {}) }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      let detail = body.slice(0, 400);
      try {
        const parsed = JSON.parse(body) as { message?: string };
        if (parsed.message) detail = parsed.message;
      } catch {
        /* Rohtext behalten */
      }
      const error = `Resend hat abgelehnt (${res.status}): ${detail || "unbekannter Fehler"}`;
      console.error(`[email] ${error}`);
      return { ok: false, error, status: res.status };
    }
    return { ok: true };
  } catch (err) {
    const error = `Netzwerkfehler beim E-Mail-Versand: ${(err as Error).message}`;
    console.error(`[email] ${error}`);
    return { ok: false, error };
  }
}

export type EmailTemplateOptions = {
  heading: string;
  /** HTML. Dynamische Werte MÜSSEN vorher durch escapeHtml() laufen. */
  bodyHtml: string;
  button?: { label: string; url: string };
  footerNote?: string;
};

/** Schlichtes, inline gestyltes Template (E-Mail-Programme unterstützen kein externes CSS). */
export function emailTemplate({ heading, bodyHtml, button, footerNote }: EmailTemplateOptions): string {
  const ACCENT = "#1f6f4a";
  const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const cta = button
    ? `<p style="margin:24px 0 0;"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:${ACCENT};color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-family:${FONT};font-size:15px;">${escapeHtml(button.label)}</a></p>`
    : "";
  const note = footerNote
    ? `<p style="margin:0 0 6px;font-size:12px;color:#6b7280;font-family:${FONT};">${escapeHtml(footerNote)}</p>`
    : "";
  return `<!doctype html><html lang="de"><body style="margin:0;background:#f4f7f5;padding:24px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:8px;padding:28px;">
<tr><td style="font-family:${FONT};color:#1f2937;font-size:15px;line-height:1.55;">
<h1 style="margin:0 0 16px;font-size:20px;color:${ACCENT};">${escapeHtml(heading)}</h1>
${bodyHtml}
${cta}
</td></tr></table>
<p style="margin:16px 0 0;max-width:560px;font-family:${FONT};">${note}<span style="font-size:12px;color:#9ca3af;">Gesendet über ${escapeHtml(BRAND_NAME)}</span></p>
</td></tr></table></body></html>`;
}
