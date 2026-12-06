import { createServerFn } from "@tanstack/react-start";
import { requireOperatorAuth } from "@/lib/operator-middleware";
import { isUuid } from "@/lib/validation";

export type OperatorCompany = {
  id: string;
  name: string;
  slug: string;
  contact_email: string;
  status: "active" | "suspended";
  created_at: string;
};

export const listCompanies = createServerFn({ method: "GET" })
  .middleware([requireOperatorAuth])
  .handler(async (): Promise<OperatorCompany[]> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("companies")
      .select("id, name, slug, contact_email, status, created_at")
      .order("created_at", { ascending: false });
    if (error) throw new Error("Firmen konnten nicht geladen werden");
    return (data ?? []) as OperatorCompany[];
  });

export const createCompany = createServerFn({ method: "POST" })
  .middleware([requireOperatorAuth])
  .inputValidator((data: unknown) => {
    const r = (data ?? {}) as { name?: unknown; adminEmail?: unknown };
    return { name: String(r.name ?? ""), adminEmail: String(r.adminEmail ?? "") };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getSiteUrl } = await import("@/lib/server/email.server");
    const { handleCreateCompany, makeInviter } = await import("@/lib/server/operator.server");
    return handleCreateCompany(
      {
        db: supabaseAdmin as never,
        actorId: context.userId,
        inviteByEmail: makeInviter(supabaseAdmin as never, `${getSiteUrl()}/auth?passwort=neu`),
      },
      data,
    );
  });

export const setCompanyStatus = createServerFn({ method: "POST" })
  .middleware([requireOperatorAuth])
  .inputValidator((data: unknown) => {
    const r = (data ?? {}) as { companyId?: unknown; status?: unknown };
    if (!isUuid(r.companyId)) throw new Error("Ungültige Firma");
    if (r.status !== "active" && r.status !== "suspended") throw new Error("Ungültiger Status");
    return { companyId: r.companyId, status: r.status as "active" | "suspended" };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: updated, error } = await supabaseAdmin
      .from("companies")
      .update({ status: data.status })
      .eq("id", data.companyId)
      .select("id");
    if (error || !updated || updated.length === 0) throw new Error("Der Status konnte nicht geändert werden");
    await supabaseAdmin.from("audit_log").insert({
      company_id: data.companyId,
      actor_id: context.userId,
      action: data.status === "suspended" ? "company_suspended" : "company_reactivated",
      target: data.companyId,
    });
    return { ok: true as const };
  });
