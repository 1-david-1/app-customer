import { createServerFn } from "@tanstack/react-start";
import type { CategoryColor } from "@/lib/categories";
import { validateCategoryIds } from "@/lib/categories";
import { requireCompanyPermission } from "@/lib/company-middleware";
import { validateCustomer } from "@/lib/customers";
import type { InquiryStatus } from "@/lib/inquiry-types";
import { isUuid } from "@/lib/validation";

export type CustomerListItem = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  inquiryCount: number;
  categoryIds: string[];
};

export type CustomerDetail = {
  customer: { id: string; name: string; email: string; phone: string | null; work_description: string | null; created_at: string };
  categories: { id: string; name: string; color: CategoryColor }[];
  inquiries: { id: string; reference: string; status: InquiryStatus; created_at: string; description: string }[];
  images: { id: string; caption: string | null; created_at: string; url: string }[];
  messages: { id: string; subject: string; body: string; created_at: string; delivery: "sent" | "queued" | "failed" }[];
};

export const listCustomers = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("customers.read")])
  .handler(async ({ context }): Promise<CustomerListItem[]> => {
    const { supabase, companyId } = context;
    const [customers, inquiries, links] = await Promise.all([
      supabase.from("customers").select("id, name, email, phone").eq("company_id", companyId).order("name", { ascending: true }).limit(2000),
      supabase.from("inquiries").select("customer_id").eq("company_id", companyId).is("deleted_at", null).limit(20000),
      supabase.from("customer_categories").select("customer_id, category_id").eq("company_id", companyId).limit(20000),
    ]);
    if (customers.error) throw new Error("Kunden konnten nicht geladen werden");
    const counts = new Map<string, number>();
    for (const r of inquiries.data ?? []) counts.set(r.customer_id as string, (counts.get(r.customer_id as string) ?? 0) + 1);
    const cats = new Map<string, string[]>();
    for (const l of links.data ?? []) cats.set(l.customer_id as string, [...(cats.get(l.customer_id as string) ?? []), l.category_id as string]);
    return (customers.data ?? []).map((c) => ({
      id: c.id as string,
      name: c.name as string,
      email: c.email as string,
      phone: (c.phone as string | null) ?? null,
      inquiryCount: counts.get(c.id as string) ?? 0,
      categoryIds: cats.get(c.id as string) ?? [],
    }));
  });

const idInput = (data: unknown) => {
  const id = (data as { id?: unknown } | null)?.id;
  if (!isUuid(id)) throw new Error("Ungültige Kunden-ID");
  return { id };
};

export const getCustomer = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("customers.read")])
  .validator(idInput)
  .handler(async ({ data, context }): Promise<CustomerDetail> => {
    const { supabase, companyId } = context;
    const { signedImageUrls } = await import("@/lib/server/customer-images.server");
    const { one } = await import("@/lib/workspace-data");

    const { data: customer, error } = await supabase
      .from("customers")
      .select("id, name, email, phone, work_description, created_at")
      .eq("id", data.id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (error || !customer) throw new Error("Kunde nicht gefunden");

    const [inquiries, links, imageRows, messageRows] = await Promise.all([
      supabase
        .from("inquiries")
        .select("id, reference, status, created_at, description")
        .eq("company_id", companyId)
        .eq("customer_id", data.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("customer_categories").select("category:categories(id, name, color)").eq("company_id", companyId).eq("customer_id", data.id),
      supabase
        .from("customer_images")
        .select("id, storage_path, caption, created_at")
        .eq("company_id", companyId)
        .eq("customer_id", data.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("customer_messages")
        .select("id, subject, body, created_at, outbox_id")
        .eq("company_id", companyId)
        .eq("customer_id", data.id)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    const outboxIds = (messageRows.data ?? []).map((m) => m.outbox_id as string | null).filter((v): v is string => !!v);
    const statuses = new Map<string, string>();
    if (outboxIds.length > 0) {
      const { data: outbox } = await supabase.from("email_outbox").select("id, status").eq("company_id", companyId).in("id", outboxIds);
      for (const o of outbox ?? []) statuses.set(o.id as string, o.status as string);
    }

    return {
      customer: customer as CustomerDetail["customer"],
      categories: (links.data ?? []).flatMap((l) => {
        const c = one(l.category as unknown as { id: string; name: string; color: CategoryColor } | null);
        return c ? [c] : [];
      }),
      inquiries: (inquiries.data ?? []) as CustomerDetail["inquiries"],
      images: await signedImageUrls(
        supabase as never,
        (imageRows.data ?? []) as { id: string; storage_path: string; caption: string | null; created_at: string }[],
        companyId,
      ),
      messages: (messageRows.data ?? []).map((m) => {
        const st = m.outbox_id ? statuses.get(m.outbox_id as string) : undefined;
        return {
          id: m.id as string,
          subject: m.subject as string,
          body: m.body as string,
          created_at: m.created_at as string,
          delivery: st === "sent" ? "sent" : st === "failed" ? "failed" : "queued",
        };
      }),
    };
  });

export const createCustomer = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("customers.write")])
  .validator((data: unknown) => {
    const r = validateCustomer(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: created, error } = await supabase
      .from("customers")
      .insert({ company_id: companyId, name: data.name, email: data.email, phone: data.phone, work_description: data.workDescription })
      .select("id")
      .single();
    if (error?.code === "23505") throw new Error("Es gibt schon einen Kunden mit dieser E-Mail-Adresse.");
    if (error || !created) throw new Error("Der Kunde konnte nicht angelegt werden");
    return { id: created.id as string };
  });

export const updateCustomer = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("customers.write")])
  .validator((data: unknown) => {
    const r = validateCustomer(data);
    if (!r.ok) throw new Error(r.message);
    if (!r.value.id) throw new Error("Ungültiger Kunde.");
    return { ...r.value, id: r.value.id };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: updated, error } = await supabase
      .from("customers")
      .update({ name: data.name, email: data.email, phone: data.phone, work_description: data.workDescription })
      .eq("id", data.id)
      .eq("company_id", companyId)
      .select("id");
    if (error?.code === "23505") throw new Error("Es gibt schon einen Kunden mit dieser E-Mail-Adresse.");
    if (error || !updated || updated.length === 0) throw new Error("Der Kunde konnte nicht gespeichert werden");
    return { ok: true as const };
  });

export const deleteCustomer = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("customers.write")])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { count } = await supabase
      .from("inquiries")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("customer_id", data.id);
    if ((count ?? 0) > 0) {
      throw new Error("Dieser Kunde hat Anfragen und kann nicht gelöscht werden. Lösche zuerst die Anfragen oder behalte den Kunden.");
    }
    const { data: images } = await supabase.from("customer_images").select("storage_path").eq("company_id", companyId).eq("customer_id", data.id);
    const { error } = await supabase.from("customers").delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error("Der Kunde konnte nicht gelöscht werden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { removeImageFiles } = await import("@/lib/server/customer-images.server");
    await removeImageFiles(supabaseAdmin as never, (images ?? []).map((i) => i.storage_path as string), companyId);
    return { ok: true as const };
  });

export const setCustomerCategories = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("customers.write")])
  .validator((data: unknown) => {
    const r = (data ?? {}) as { customerId?: unknown; categoryIds?: unknown };
    if (!isUuid(r.customerId)) throw new Error("Ungültiger Kunde");
    const ids = validateCategoryIds(r.categoryIds);
    if (!ids.ok) throw new Error(ids.message);
    return { customerId: r.customerId, categoryIds: ids.value };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: owned } = await supabase.from("customers").select("id").eq("id", data.customerId).eq("company_id", companyId).maybeSingle();
    if (!owned) throw new Error("Kunde nicht gefunden");
    if (data.categoryIds.length > 0) {
      const { data: cats } = await supabase.from("categories").select("id").eq("company_id", companyId).in("id", data.categoryIds);
      if ((cats ?? []).length !== data.categoryIds.length) throw new Error("Eine Kategorie wurde nicht gefunden");
    }
    const { error: delError } = await supabase.from("customer_categories").delete().eq("company_id", companyId).eq("customer_id", data.customerId);
    if (delError) throw new Error("Die Kategorien konnten nicht gespeichert werden");
    if (data.categoryIds.length > 0) {
      const { error } = await supabase
        .from("customer_categories")
        .insert(data.categoryIds.map((category_id) => ({ company_id: companyId, customer_id: data.customerId, category_id })));
      if (error) throw new Error("Die Kategorien konnten nicht gespeichert werden");
    }
    return { ok: true as const };
  });

export const uploadCustomerImage = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("customers.write")])
  .validator((data: unknown) => {
    const r = (data ?? {}) as { customerId?: unknown; dataUrl?: unknown; caption?: unknown };
    if (!isUuid(r.customerId)) throw new Error("Ungültiger Kunde");
    if (typeof r.dataUrl !== "string" || r.dataUrl.length > 8_000_000) throw new Error("Das Bild ist ungültig oder zu groß.");
    const caption = typeof r.caption === "string" ? r.caption.trim() : "";
    if (caption.length > 500) throw new Error("Die Beschreibung ist zu lang (höchstens 500 Zeichen).");
    return { customerId: r.customerId, dataUrl: r.dataUrl, caption: caption || null };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: owned } = await supabase.from("customers").select("id").eq("id", data.customerId).eq("company_id", companyId).maybeSingle();
    if (!owned) throw new Error("Kunde nicht gefunden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { storeCustomerImage } = await import("@/lib/server/customer-images.server");
    return storeCustomerImage({ admin: supabaseAdmin as never, companyId, customerId: data.customerId }, data.dataUrl, data.caption);
  });

export const updateCustomerImageCaption = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("customers.write")])
  .validator((data: unknown) => {
    const r = (data ?? {}) as { id?: unknown; caption?: unknown };
    if (!isUuid(r.id)) throw new Error("Ungültiges Bild");
    const caption = typeof r.caption === "string" ? r.caption.trim() : "";
    if (caption.length > 500) throw new Error("Die Beschreibung ist zu lang (höchstens 500 Zeichen).");
    return { id: r.id, caption: caption || null };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: updated, error } = await supabase
      .from("customer_images")
      .update({ caption: data.caption })
      .eq("id", data.id)
      .eq("company_id", companyId)
      .select("id");
    if (error || !updated || updated.length === 0) throw new Error("Die Beschreibung konnte nicht gespeichert werden");
    return { ok: true as const };
  });

export const deleteCustomerImage = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("customers.write")])
  .validator((data: unknown) => {
    const id = (data as { id?: unknown } | null)?.id;
    if (!isUuid(id)) throw new Error("Ungültiges Bild");
    return { id };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { data: removed, error } = await supabase
      .from("customer_images")
      .delete()
      .eq("id", data.id)
      .eq("company_id", companyId)
      .select("storage_path");
    if (error || !removed || removed.length === 0) throw new Error("Das Bild konnte nicht gelöscht werden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { removeImageFiles } = await import("@/lib/server/customer-images.server");
    await removeImageFiles(supabaseAdmin as never, removed.map((r) => r.storage_path as string), companyId);
    return { ok: true as const };
  });
