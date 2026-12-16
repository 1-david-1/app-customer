import { createServerFn } from "@tanstack/react-start";
import { requireCompanyPermission } from "@/lib/company-middleware";
import { normalizeLayout, validateLayout, type WidgetState } from "@/lib/dashboard-layout";
import { validateWorkspaceSettings, type WorkspaceSettings } from "@/lib/settings";
import { loadWorkspaceSettings } from "@/lib/workspace-data";

export const getWorkspaceSettings = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("company.read")])
  .handler(async ({ context }): Promise<WorkspaceSettings> => {
    const s = await loadWorkspaceSettings(context.supabase as never, context.companyId);
    return { messagingEnabled: s.messagingEnabled, avgOrderHours: s.avgOrderHours, capacityBufferPct: s.capacityBufferPct };
  });

/** Schreibt ein Teilstück der Einstellungen. Fehlt die Zeile (sollte nicht vorkommen), wird sie mit der Service-Rolle angelegt. */
async function patchSettings(
  supabase: { from: (t: "company_settings") => any }, // eslint-disable-line @typescript-eslint/no-explicit-any
  companyId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { data, error } = await supabase.from("company_settings").update(patch).eq("company_id", companyId).select("company_id");
  if (error) throw new Error("Die Einstellungen konnten nicht gespeichert werden");
  if (data && data.length > 0) return;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error: insertError } = await supabaseAdmin.from("company_settings").upsert({ company_id: companyId, ...patch } as never);
  if (insertError) throw new Error("Die Einstellungen konnten nicht gespeichert werden");
}

export const saveWorkspaceSettings = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("settings.manage")])
  .validator((data: unknown) => {
    const r = validateWorkspaceSettings(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    await patchSettings(context.supabase as never, context.companyId, {
      messaging_enabled: data.messagingEnabled,
      avg_order_hours: data.avgOrderHours,
      capacity_buffer_pct: data.capacityBufferPct,
    });
    return { ok: true as const };
  });

export const getDashboardLayout = createServerFn({ method: "GET" })
  .middleware([requireCompanyPermission("company.read")])
  .handler(async ({ context }): Promise<WidgetState[]> => {
    const s = await loadWorkspaceSettings(context.supabase as never, context.companyId);
    return normalizeLayout(s.dashboardWidgets);
  });

export const saveDashboardLayout = createServerFn({ method: "POST" })
  .middleware([requireCompanyPermission("dashboard.customize")])
  .validator((data: unknown) => {
    const r = validateLayout(data);
    if (!r.ok) throw new Error(r.message);
    return r.value;
  })
  .handler(async ({ data, context }) => {
    await patchSettings(context.supabase as never, context.companyId, { dashboard_widgets: data });
    return { ok: true as const };
  });
