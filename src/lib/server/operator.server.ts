// Server-only: Der Admin legt Firmen an. Dieses Modul liest nie Kunden-, Mitarbeiter-, Auftrags- oder Finanzdaten.
// Das Startpasswort wird nur an Supabase Auth weitergereicht und weder gespeichert noch protokolliert.
import { passwordProblem } from "@/lib/password";
import { slugify, uniqueSlug } from "@/lib/slug";
import type { DbClient } from "@/lib/server/db";
import { cleanText, isEmail } from "@/lib/validation";

export type CreateUserResult = { userId: string } | { error: string; exists?: boolean };

export type CreateCompanyDeps = {
  /** Service-Rolle: legt Firma und Zugang an. */
  db: DbClient;
  /** Admin, der die Firma anlegt (für das Protokoll). */
  actorId: string | null;
  /** Legt das Konto mit Startpasswort an (E-Mail bestätigt, damit die Anmeldung sofort geht). */
  createUser(email: string, password: string): Promise<CreateUserResult>;
  /** Entfernt ein eben angelegtes Konto wieder, wenn ein späterer Schritt scheitert. */
  deleteUser(userId: string): Promise<void>;
};

const MAX_SLUG_TRIES = 3;

export type CreateCompanyInput = {
  name: string;
  adminEmail: string;
  password: string;
  contactPerson?: string;
  contactPhone?: string;
};

/**
 * Legt Firma an, erstellt den Zugang mit Startpasswort und trägt ihn als Firmenbenutzer ein, der das Passwort
 * beim ersten Login ändern muss. Scheitert ein Schritt, wird alles wieder entfernt, damit nichts halb angelegt bleibt.
 */
export async function handleCreateCompany(
  deps: CreateCompanyDeps,
  input: CreateCompanyInput,
): Promise<{ companyId: string; slug: string }> {
  const name = cleanText(input?.name);
  const adminEmail = cleanText(input?.adminEmail);
  const contactPerson = cleanText(input?.contactPerson) || null;
  const contactPhone = cleanText(input?.contactPhone) || null;
  if (!name || name.length > 120) throw new Error("Bitte gib einen Firmennamen an (höchstens 120 Zeichen).");
  if (!adminEmail || !isEmail(adminEmail)) throw new Error("Bitte gib eine gültige E-Mail-Adresse für den Zugang an.");
  const problem = passwordProblem(typeof input?.password === "string" ? input.password : "");
  if (problem) throw new Error(problem);
  if (contactPerson && contactPerson.length > 120) throw new Error("Der Name der Ansprechperson ist zu lang (höchstens 120 Zeichen).");
  if (contactPhone && contactPhone.length > 40) throw new Error("Die Telefonnummer ist zu lang (höchstens 40 Zeichen).");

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
      .insert({ name, slug, contact_email: adminEmail, contact_person: contactPerson, contact_phone: contactPhone })
      .select("id")
      .single();
    if (!error && data) companyId = data.id as string;
    else if (error?.code !== "23505") throw new Error("Die Firma konnte nicht angelegt werden.");
  }
  if (!companyId) throw new Error("Die Firma konnte nicht angelegt werden (keine freie Adresse).");

  const rollbackCompany = async () => {
    const { error } = await db.from("companies").delete().eq("id", companyId as string);
    if (error) console.error("[admin] Firma konnte nach Fehler nicht entfernt werden:", error.message);
  };

  const created = await deps.createUser(adminEmail, input.password);
  if ("error" in created) {
    await rollbackCompany();
    throw new Error(
      created.exists
        ? "Für diese E-Mail-Adresse gibt es schon ein Konto. Jede Firma braucht eine eigene Adresse."
        : `Der Zugang konnte nicht angelegt werden: ${created.error}`,
    );
  }

  const { error: memberError } = await db
    .from("company_members")
    .insert({ company_id: companyId, user_id: created.userId, role: "company_user", must_change_password: true });
  if (memberError) {
    await deps.deleteUser(created.userId).catch((e) => console.error("[admin] Konto konnte nicht entfernt werden:", (e as Error).message));
    await rollbackCompany();
    throw new Error("Der Zugang konnte der Firma nicht zugeordnet werden.");
  }

  const { error: logError } = await db
    .from("audit_log")
    .insert({ company_id: companyId, actor_id: deps.actorId, action: "company_created", target: name });
  if (logError) console.error("[admin] Protokolleintrag fehlt:", logError.message);

  return { companyId, slug };
}

type AdminApi = {
  auth: {
    admin: {
      createUser(a: { email: string; password: string; email_confirm: boolean }): Promise<{
        data: { user: { id: string } | null };
        error: { message: string; status?: number; code?: string } | null;
      }>;
      deleteUser(id: string): Promise<{ error: { message: string } | null }>;
    };
  };
};

/** Legt das Konto mit Startpasswort an. Ein vorhandenes Konto wird nie übernommen oder verändert. */
export function makeUserCreator(admin: AdminApi): CreateCompanyDeps["createUser"] {
  return async (email, password) => {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (!error && data.user) return { userId: data.user.id };
    const exists = error?.code === "email_exists" || error?.status === 422 || /already|registered|exists/i.test(error?.message ?? "");
    return { error: exists ? "Konto existiert bereits" : (error?.message ?? "Unbekannter Fehler"), exists };
  };
}

export function makeUserDeleter(admin: AdminApi): CreateCompanyDeps["deleteUser"] {
  return async (id) => {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) throw new Error(error.message);
  };
}
