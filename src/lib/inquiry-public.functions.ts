import { createServerFn } from "@tanstack/react-start";
import { SOFT_LIMIT_PER_HOUR } from "@/lib/inquiry-intake";
import type { SubmitResult } from "@/lib/server/intake.server";

const SLUG_RE = /^[a-z0-9-]{1,60}$/;

function parseSlug(value: unknown): string {
  if (typeof value !== "string" || !SLUG_RE.test(value)) throw new Error("Ungültige Adresse");
  return value;
}

export type PublicCompany = {
  name: string;
  privacyUrl: string | null;
  imprintUrl: string | null;
  open: boolean;
  services: string[];
};

/** Öffentliche Angaben für das Formular einer Firma (nur Name, Links, offen/geschlossen, Leistungen). */
export const getPublicCompany = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => ({ slug: parseSlug((data as { slug?: unknown } | null)?.slug) }))
  .handler(async ({ data }): Promise<PublicCompany | null> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: company, error } = await supabaseAdmin
      .from("companies")
      .select("id, name, privacy_url, imprint_url, status")
      .eq("slug", data.slug)
      .maybeSingle();
    if (error) throw new Error("Firma konnte nicht geladen werden");
    if (!company) return null;
    const { data: services } = await supabaseAdmin
      .from("services")
      .select("name")
      .eq("company_id", company.id)
      .eq("active", true)
      .order("sort", { ascending: true })
      .order("name", { ascending: true });
    return {
      name: company.name,
      privacyUrl: company.privacy_url,
      imprintUrl: company.imprint_url,
      open: company.status === "active",
      services: (services ?? []).map((s) => s.name as string),
    };
  });

/** Öffentliche Absendung des Formulars. Antwort „ok“ nur nach erfolgreichem Speichern. */
export const submitInquiry = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    const o = (data ?? {}) as { slug?: unknown; form?: unknown };
    return { slug: parseSlug(o.slug), form: o.form };
  })
  .handler(async ({ data }): Promise<SubmitResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { handleSubmit } = await import("@/lib/server/intake.server");
    const { checkRateLimit, clientIp } = await import("@/lib/server/rate-limit.server");
    const { flushOutboxSafely } = await import("@/lib/server/outbox.server");
    const { sendEmail } = await import("@/lib/server/email.server");
    const ip = clientIp();
    return handleSubmit(
      {
        db: supabaseAdmin as never,
        getCompanyBySlug: async (slug) => {
          const { data: c, error } = await supabaseAdmin
            .from("companies")
            .select("id, name, contact_email, status")
            .eq("slug", slug)
            .maybeSingle();
          if (error) throw new Error(error.message);
          return c ? { id: c.id, name: c.name, contactEmail: c.contact_email, status: c.status as "active" | "suspended" } : null;
        },
        withinIpLimit: () =>
          checkRateLimit({ action: "inquiry_submit", key: ip, max: SOFT_LIMIT_PER_HOUR, windowSeconds: 3600 }),
        flushOutbox: () => flushOutboxSafely(supabaseAdmin as never, sendEmail),
      },
      data.slug,
      data.form,
    );
  });
