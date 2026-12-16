import { createServerFn } from "@tanstack/react-start";
import { validateUpdateCompany } from "@/lib/company-admin";
import { requirePlatformPermission } from "@/lib/operator-middleware";
import { isUuid } from "@/lib/validation";

/** Firmen-Datensatz, wie der Admin ihn sieht. Enthält nichts aus dem Arbeitsbereich der Firma (Kunden, Mitarbeiter, Aufträge, Finanzen). */
export type OperatorCompany = {
  id: string;
  name: string;
  slug: string;
  contact_email: string;
  contact_person: string | null;
  contact_phone: string | null;
  status: "active" | "suspended";
  created_at: string;
  /** true, solange die Firma das Startpasswort noch nicht durch ein eigenes ersetzt hat. */
  password_pending: boolean;
};

export const listCompanies = createServerFn({ method: "GET" })
  .middleware([requirePlatformPermission("companies.read")])
  .handler(async (): Promise<OperatorCompany[]> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [companies, members] = await Promise.all([
      supabaseAdmin
        .from("companies")
        .select("id, name, slug, contact_email, contact_person, contact_phone, status, created_at")
        .order("created_at", { ascending: false }),
      supabaseAdmin.from("company_members").select("company_id, must_change_password"),
    ]);
    if (companies.error) throw new Error("Firmen konnten nicht geladen werden");
    const pending = new Set((members.data ?? []).filter((m) => m.must_change_password).map((m) => m.company_id as string));
    return (companies.data ?? []).map((c) => ({ ...(c as Omit<OperatorCompany, "password_pending">), password_pending: pending.has(c.id as string) }));
  });

export const createCompany = createServerFn({ method: "POST" })
  .middleware([requirePlatformPermission("companies.create")])
  .validator((data: unknown) => {
    const r = (data ?? {}) as Record<string, unknown>;
    return {
      name: String(r.name ?? ""),
      adminEmail: String(r.adminEmail ?? ""),
      password: String(r.password ?? ""),
      contactPerson: typeof r.contactPerson === "string" ? r.contactPerson : "",
      contactPhone: typeof r.contactPhone === "string" ? r.contactPhone : "",
    };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { handleCreateCompany, makeUserCreator, makeUserDeleter } = await import("@/lib/server/operator.server");
    return handleCreateCompany(
      {
        db: supabaseAdmin as never,
        actorId: context.userId,
        createUser: makeUserCreator(supabaseAdmin as never),
        deleteUser: makeUserDeleter(supabaseAdmin as never),
      },
      data,
    );
  });

export const updateCompany = createServerFn({ method: "POST" })
  .middleware([requirePlatformPermission("companies.manage")])
  .validator((data: unknown) => validateUpdateCompany(data))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: updated, error } = await supabaseAdmin
      .from("companies")
      .update({ name: data.name, contact_person: data.contactPerson, contact_phone: data.contactPhone })
      .eq("id", data.companyId)
      .select("id");
    if (error || !updated || updated.length === 0) throw new Error("Die Firma konnte nicht gespeichert werden");
    await supabaseAdmin
      .from("audit_log")
      .insert({ company_id: data.companyId, actor_id: context.userId, action: "company_updated", target: data.name });
    return { ok: true as const };
  });

export const setCompanyStatus = createServerFn({ method: "POST" })
  .middleware([requirePlatformPermission("companies.manage")])
  .validator((data: unknown) => {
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

/**
 * Schickt der Firma eine E-Mail mit einem Link, über den sie selbst ein neues Passwort festlegt.
 * Der Admin sieht und setzt dabei nie ein Passwort; der Link geht nur an die Firmen-E-Mail.
 */
export const sendPasswordResetLink = createServerFn({ method: "POST" })
  .middleware([requirePlatformPermission("companies.manage")])
  .validator((data: unknown) => {
    const id = (data as { companyId?: unknown } | null)?.companyId;
    if (!isUuid(id)) throw new Error("Ungültige Firma");
    return { companyId: id };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { publicAuthClient } = await import("@/lib/server/auth-client.server");
    const { getSiteUrl } = await import("@/lib/server/email.server");
    const { checkRateLimit } = await import("@/lib/server/rate-limit.server");

    if (!(await checkRateLimit({ action: "password-reset-link", key: data.companyId, max: 5, windowSeconds: 3600 }))) {
      throw new Error("Es wurden schon mehrere Links gesendet. Bitte warte eine Stunde.");
    }
    const { data: company } = await supabaseAdmin.from("companies").select("contact_email").eq("id", data.companyId).maybeSingle();
    const { data: member } = await supabaseAdmin.from("company_members").select("user_id").eq("company_id", data.companyId).maybeSingle();
    if (!company || !member) throw new Error("Zu dieser Firma gibt es keinen Zugang.");
    const { data: user } = await supabaseAdmin.auth.admin.getUserById(member.user_id as string);
    const email = user?.user?.email;
    if (!email) throw new Error("Zu dieser Firma gibt es keinen Zugang.");
    const { error } = await publicAuthClient().auth.resetPasswordForEmail(email, { redirectTo: `${getSiteUrl()}/auth?passwort=neu` });
    if (error) throw new Error("Die E-Mail konnte nicht gesendet werden. Bitte versuche es später noch einmal.");
    await supabaseAdmin
      .from("audit_log")
      .insert({ company_id: data.companyId, actor_id: context.userId, action: "password_reset_link_sent", target: null });
    return { ok: true as const };
  });
