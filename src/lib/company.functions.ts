import { createServerFn } from "@tanstack/react-start";
import { requireCompanyPermission } from "@/lib/company-middleware";

export type MyCompany = {
  companyId: string;
  name: string;
  slug: string;
  contactEmail: string;
  privacyUrl: string | null;
  imprintUrl: string | null;
  overdueHours: number;
};

/** Daten der eigenen Firma des angemeldeten Firmenbenutzers. */
export const getMyCompany = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("company.read")])
  .handler(async ({ context }): Promise<MyCompany> => {
    const { supabase, companyId } = context;
    const { data, error } = await supabase
      .from("companies")
      .select("id, name, slug, contact_email, privacy_url, imprint_url, overdue_hours")
      .eq("id", companyId)
      .single();
    if (error) throw error;
    return {
      companyId: data.id,
      name: data.name,
      slug: data.slug,
      contactEmail: data.contact_email,
      privacyUrl: data.privacy_url,
      imprintUrl: data.imprint_url,
      overdueHours: data.overdue_hours,
    };
  });
