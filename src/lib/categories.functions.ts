import { createServerFn } from "@tanstack/react-start";
import { validateCategory, type CategoryColor } from "@/lib/categories";
import { requireCompanyPermission } from "@/lib/company-middleware";
import { isUuid } from "@/lib/validation";

export type CategoryItem = { id: string; name: string; color: CategoryColor; customerCount: number };

export const listCategories = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("customers.read")])
  .handler(async ({ context }): Promise<CategoryItem[]> => {
    const { supabase, companyId } = context;
    const [cats, links] = await Promise.all([
      supabase.from("categories").select("id, name, color").eq("company_id", companyId).order("sort").order("name"),
      supabase.from("customer_categories").select("category_id").eq("company_id", companyId).limit(20000),
    ]);
    if (cats.error) throw new Error("Kategorien konnten nicht geladen werden");
    const counts = new Map<string, number>();
    for (const l of links.data ?? []) counts.set(l.category_id as string, (counts.get(l.category_id as string) ?? 0) + 1);
    return (cats.data ?? []).map((c) => ({
      id: c.id as string,
      name: c.name as string,
      color: c.color as CategoryColor,
      customerCount: counts.get(c.id as string) ?? 0,
    }));
  });

export const saveCategory = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("categories.manage")])
  .validator((data: unknown) => {
    const r = validateCategory(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    if (data.id) {
      const { data: updated, error } = await supabase
        .from("categories")
        .update({ name: data.name, color: data.color })
        .eq("id", data.id)
        .eq("company_id", companyId)
        .select("id");
      if (error?.code === "23505") throw new Error("Eine Kategorie mit diesem Namen gibt es schon.");
      if (error || !updated || updated.length === 0) throw new Error("Die Kategorie konnte nicht gespeichert werden");
      return { ok: true as const, id: data.id };
    }
    const { data: last } = await supabase
      .from("categories")
      .select("sort")
      .eq("company_id", companyId)
      .order("sort", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data: created, error } = await supabase
      .from("categories")
      .insert({ company_id: companyId, name: data.name, color: data.color, sort: ((last?.sort as number | undefined) ?? 0) + 1 })
      .select("id")
      .single();
    if (error?.code === "23505") throw new Error("Eine Kategorie mit diesem Namen gibt es schon.");
    if (error || !created) throw new Error("Die Kategorie konnte nicht gespeichert werden");
    return { ok: true as const, id: created.id as string };
  });

export const deleteCategory = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("categories.manage")])
  .validator((data: unknown) => {
    const id = (data as { id?: unknown } | null)?.id;
    if (!isUuid(id)) throw new Error("Ungültige Kategorie");
    return { id };
  })
  .handler(async ({ data, context }) => {
    const { supabase, companyId } = context;
    const { error } = await supabase.from("categories").delete().eq("id", data.id).eq("company_id", companyId);
    if (error) throw new Error("Die Kategorie konnte nicht gelöscht werden");
    return { ok: true as const };
  });
