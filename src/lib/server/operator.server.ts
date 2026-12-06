// Server-only: Betreiber legt Firmen an. Dieses Modul liest nie Kunden- oder Anfragedaten.
import { slugify, uniqueSlug } from "@/lib/slug";
import type { DbClient } from "@/lib/server/db";
import { cleanText, isEmail } from "@/lib/validation";

export type InviteResult = { userId: string; existing: boolean } | { error: string };

export type CreateCompanyDeps = {
  /** Service-Rolle: legt Firma und Mitgliedschaft an. */
  db: DbClient;
  /** Betreiber, der die Firma anlegt (für das Protokoll). */
  actorId: string | null;
  inviteByEmail(email: string): Promise<InviteResult>;
};

const MAX_SLUG_TRIES = 3;

/**
 * Legt Firma an, lädt den Admin ein und trägt ihn als Mitglied ein.
 * Scheitert ein Schritt, wird die Firma wieder entfernt, damit nichts halb angelegt bleibt.
 */
export async function handleCreateCompany(
  deps: CreateCompanyDeps,
  input: { name: string; adminEmail: string },
): Promise<{ companyId: string; slug: string; existingUser: boolean }> {
  const name = cleanText(input?.name);
  const adminEmail = cleanText(input?.adminEmail);
  if (!name || name.length > 120) throw new Error("Bitte gib einen Firmennamen an (höchstens 120 Zeichen).");
  if (!adminEmail || !isEmail(adminEmail)) throw new Error("Bitte gib eine gültige E-Mail-Adresse für den Admin an.");

  const { db } = deps;
  const base = slugify(name);
  let companyId: string | null = null;
  let slug = base;

  for (let attempt = 0; attempt < MAX_SLUG_TRIES && !companyId; attempt++) {
    const { data: similar, error: readError } = await db.from("companies").select("slug").like("slug", `${base}%`);
    if (readError) throw new Error("Die Firmenadresse konnte nicht geprüft werden.");
    slug = uniqueSlug(base, new Set((similar ?? []).map((r) => r.slug as string)));
    const { data, error } = await db
      .from("companies")
      .insert({ name, slug, contact_email: adminEmail })
      .select("id")
      .single();
    if (!error && data) companyId = data.id as string;
    else if (error?.code !== "23505") throw new Error("Die Firma konnte nicht angelegt werden.");
  }
  if (!companyId) throw new Error("Die Firma konnte nicht angelegt werden (keine freie Adresse).");

  const rollback = async () => {
    const { error } = await db.from("companies").delete().eq("id", companyId as string);
    if (error) console.error("[operator] Firma konnte nach Fehler nicht entfernt werden:", error.message);
  };

  const invite = await deps.inviteByEmail(adminEmail);
  if ("error" in invite) {
    await rollback();
    throw new Error(`Die Einladung konnte nicht gesendet werden: ${invite.error}`);
  }

  const { error: memberError } = await db
    .from("company_members")
    .insert({ company_id: companyId, user_id: invite.userId, role: "admin" });
  if (memberError) {
    await rollback();
    throw new Error("Der Admin konnte der Firma nicht zugeordnet werden.");
  }

  const { error: logError } = await db
    .from("audit_log")
    .insert({ company_id: companyId, actor_id: deps.actorId, action: "company_created", target: name });
  if (logError) console.error("[operator] Protokolleintrag fehlt:", logError.message);

  return { companyId, slug, existingUser: invite.existing };
}

type AdminApi = {
  auth: {
    admin: {
      inviteUserByEmail(email: string, o: { redirectTo: string }): Promise<{ data: { user: { id: string } | null }; error: { message: string; status?: number } | null }>;
      listUsers(o: { page: number; perPage: number }): Promise<{ data: { users: { id: string; email?: string | null }[] }; error: { message: string } | null }>;
    };
  };
};

/** Einladung per E-Mail; hat die Person schon ein Konto, wird dieses verwendet (ohne neue Einladung). */
export function makeInviter(admin: AdminApi, redirectTo: string): CreateCompanyDeps["inviteByEmail"] {
  return async (email) => {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
    if (!error && data.user) return { userId: data.user.id, existing: false };
    const already = error?.status === 422 || /already|registered|exists/i.test(error?.message ?? "");
    if (already) {
      const wanted = email.toLowerCase();
      for (let page = 1; page <= 10; page++) {
        const res = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (res.error) break;
        const hit = res.data.users.find((u) => u.email?.toLowerCase() === wanted);
        if (hit) return { userId: hit.id, existing: true };
        if (res.data.users.length < 1000) break;
      }
    }
    return { error: error?.message ?? "Einladung fehlgeschlagen" };
  };
}
