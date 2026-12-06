import { createServerFn } from "@tanstack/react-start";
import { requireCompanyAuth } from "@/lib/company-middleware";
import type { InquiryStatus } from "@/lib/inquiry-types";
import { isUuid } from "@/lib/validation";

export type CustomerListItem = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  inquiryCount: number;
};

export type CustomerDetail = {
  customer: { id: string; name: string; email: string; phone: string | null; created_at: string };
  inquiries: { id: string; reference: string; status: InquiryStatus; created_at: string; description: string }[];
};

export const listCustomers = createServerFn({ method: "GET" })
  .middleware([requireCompanyAuth])
  .handler(async ({ context }): Promise<CustomerListItem[]> => {
    const { supabase, companyId } = context;
    const [customers, inquiries] = await Promise.all([
      supabase.from("customers").select("id, name, email, phone").eq("company_id", companyId).order("name", { ascending: true }).limit(2000),
      supabase.from("inquiries").select("customer_id").eq("company_id", companyId).is("deleted_at", null).limit(20000),
    ]);
    if (customers.error) throw new Error("Kunden konnten nicht geladen werden");
    const counts = new Map<string, number>();
    for (const r of inquiries.data ?? []) counts.set(r.customer_id as string, (counts.get(r.customer_id as string) ?? 0) + 1);
    return (customers.data ?? []).map((c) => ({
      id: c.id as string,
      name: c.name as string,
      email: c.email as string,
      phone: (c.phone as string | null) ?? null,
      inquiryCount: counts.get(c.id as string) ?? 0,
    }));
  });

export const getCustomer = createServerFn({ method: "GET" })
  .middleware([requireCompanyAuth])
  .inputValidator((data: unknown) => {
    const id = (data as { id?: unknown } | null)?.id;
    if (!isUuid(id)) throw new Error("Ungültige Kunden-ID");
    return { id };
  })
  .handler(async ({ data, context }): Promise<CustomerDetail> => {
    const { supabase, companyId } = context;
    const { data: customer, error } = await supabase
      .from("customers")
      .select("id, name, email, phone, created_at")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (error || !customer) throw new Error("Kunde nicht gefunden");
    const { data: inquiries } = await supabase
      .from("inquiries")
      .select("id, reference, status, created_at, description")
      .eq("company_id", companyId)
      .eq("customer_id", data.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100);
    return { customer: customer as CustomerDetail["customer"], inquiries: (inquiries ?? []) as CustomerDetail["inquiries"] };
  });
