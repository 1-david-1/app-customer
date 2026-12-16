/** Gemeinsame Abfragen für den Arbeitsbereich. Läuft mit dem Nutzer-Client, also unter den Zugriffsregeln der Datenbank. */
import type { DbClient } from "@/lib/server/db";

export type WorkspaceSettingsRow = {
  messagingEnabled: boolean;
  avgOrderHours: number;
  capacityBufferPct: number;
};

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettingsRow = { messagingEnabled: false, avgOrderHours: 8, capacityBufferPct: 15 };

/** Einstellungen der Firma; fehlt die Zeile (sollte nicht vorkommen), gelten die Standardwerte. */
export async function loadWorkspaceSettings(db: DbClient, companyId: string): Promise<WorkspaceSettingsRow & { dashboardWidgets: unknown }> {
  const { data, error } = await db
    .from("company_settings")
    .select("messaging_enabled, avg_order_hours, capacity_buffer_pct, dashboard_widgets")
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) throw new Error("Die Einstellungen konnten nicht geladen werden");
  if (!data) return { ...DEFAULT_WORKSPACE_SETTINGS, dashboardWidgets: [] };
  return {
    messagingEnabled: data.messaging_enabled === true,
    avgOrderHours: Number(data.avg_order_hours),
    capacityBufferPct: Number(data.capacity_buffer_pct),
    dashboardWidgets: data.dashboard_widgets,
  };
}

/** Eine einzelne Relation, die Supabase als Objekt oder als Liste liefert, als Objekt. */
export function one<T>(value: T | T[] | null | undefined): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}
