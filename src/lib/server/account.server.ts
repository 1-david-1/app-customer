// Server-only: Passwort beim ersten Login ändern. Das neue Passwort geht nur an Supabase Auth.
// Weder der Admin noch die App speichern oder protokollieren es.
import { passwordProblem } from "@/lib/password";
import type { DbClient } from "@/lib/server/db";

export type ChangePasswordDeps = {
  /** Service-Rolle: Mitgliedschaft lesen und freischalten, Protokoll schreiben. */
  db: DbClient;
  userId: string;
  email: string;
  /** Meldet mit E-Mail und Passwort an und liefert die Nutzer-ID, wenn das Passwort stimmt. Speichert keine Sitzung. */
  verifyPassword(email: string, password: string): Promise<string | null>;
  /** Setzt das neue Passwort (Supabase Auth, Admin-Schnittstelle). */
  setPassword(userId: string, password: string): Promise<{ error?: string }>;
  /** Hinweis-Mail an die Firma; darf scheitern. */
  notify(companyId: string): Promise<void>;
};

export type ChangePasswordInput = { currentPassword: string; newPassword: string };

/**
 * Prüft das Startpasswort, setzt das neue und schaltet den Zugang frei (must_change_password = false).
 * Das Freischalten kommt erst NACH dem Setzen des neuen Passworts. Scheitert es, lässt sich der Vorgang
 * wiederholen: Stimmt dann das „aktuelle“ Passwort nicht mehr, aber das neue, wird nur noch freigeschaltet.
 */
export async function handleChangeInitialPassword(deps: ChangePasswordDeps, input: ChangePasswordInput): Promise<{ ok: true }> {
  const { db, userId, email } = deps;
  const current = typeof input?.currentPassword === "string" ? input.currentPassword : "";
  const next = typeof input?.newPassword === "string" ? input.newPassword : "";
  if (!current) throw new Error("Bitte gib dein bisheriges (Start-)Passwort ein.");
  const problem = passwordProblem(next, current);
  if (problem) throw new Error(problem);

  const { data: member, error } = await db
    .from("company_members")
    .select("company_id, must_change_password")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Das Passwort konnte nicht geändert werden. Bitte versuche es erneut.");
  if (!member) throw new Error("Dein Konto gehört zu keiner Firma.");
  if (!member.must_change_password) {
    throw new Error("Dein Passwort ist schon geändert. Über „Passwort vergessen“ auf der Anmeldeseite kannst du es erneut ändern.");
  }

  let alreadySet = false;
  const verified = await deps.verifyPassword(email, current);
  if (verified !== userId) {
    // Ein früherer Versuch kann das Passwort gesetzt, aber die Freischaltung verfehlt haben.
    alreadySet = (await deps.verifyPassword(email, next)) === userId;
    if (!alreadySet) throw new Error("Das bisherige Passwort stimmt nicht.");
  }

  if (!alreadySet) {
    const set = await deps.setPassword(userId, next);
    if (set.error) throw new Error("Das neue Passwort konnte nicht gespeichert werden. Bitte versuche es erneut.");
  }

  const { data: unlocked, error: unlockError } = await db
    .from("company_members")
    .update({ must_change_password: false })
    .eq("user_id", userId)
    .select("company_id");
  if (unlockError || !unlocked || unlocked.length === 0) {
    throw new Error("Das Passwort wurde gespeichert, der Zugang aber noch nicht freigeschaltet. Bitte versuche es noch einmal.");
  }

  const { error: logError } = await db
    .from("audit_log")
    .insert({ company_id: member.company_id, actor_id: userId, action: "first_password_set", target: null });
  if (logError) console.error("[account] Protokolleintrag fehlt:", logError.message);
  await deps.notify(member.company_id as string).catch((e) => console.error("[account] Hinweis-Mail nicht möglich:", (e as Error).message));
  return { ok: true };
}
