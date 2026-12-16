import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Erster Login: Startpasswort durch ein eigenes ersetzen. Nur mit angemeldeter Sitzung (auch wenn das Passwort
 * noch geändert werden muss; alle anderen Firmen-Funktionen sind bis dahin gesperrt). Siehe account.server.ts.
 */
export const changeInitialPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => {
    const r = (data ?? {}) as { currentPassword?: unknown; newPassword?: unknown };
    return { currentPassword: String(r.currentPassword ?? ""), newPassword: String(r.newPassword ?? "") };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { handleChangeInitialPassword } = await import("@/lib/server/account.server");
    const { publicAuthClient } = await import("@/lib/server/auth-client.server");
    const { checkRateLimit } = await import("@/lib/server/rate-limit.server");
    const { emailTemplate, escapeHtml, sendEmail } = await import("@/lib/server/email.server");
    const { enqueueEmail, flushOutboxSafely } = await import("@/lib/server/outbox.server");

    const email = typeof context.claims.email === "string" ? context.claims.email : "";
    if (!email) throw new Error("Dein Konto hat keine E-Mail-Adresse.");
    if (!(await checkRateLimit({ action: "change-password", key: context.userId, max: 10, windowSeconds: 3600 }))) {
      throw new Error("Zu viele Versuche. Bitte warte eine Stunde und versuche es dann noch einmal.");
    }

    return handleChangeInitialPassword(
      {
        db: supabaseAdmin as never,
        userId: context.userId,
        email,
        verifyPassword: async (mail, password) => {
          const { data: session, error } = await publicAuthClient().auth.signInWithPassword({ email: mail, password });
          return error ? null : (session.user?.id ?? null);
        },
        setPassword: async (userId, password) => {
          const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password });
          return error ? { error: error.message } : {};
        },
        notify: async (companyId) => {
          const { data: company } = await supabaseAdmin.from("companies").select("name, contact_email").eq("id", companyId).maybeSingle();
          if (!company) return;
          await enqueueEmail(supabaseAdmin as never, {
            companyId,
            to: company.contact_email as string,
            subject: "Das Passwort für euren Zugang wurde festgelegt",
            html: emailTemplate({
              heading: "Passwort festgelegt",
              bodyHtml: `<p>Für den Zugang von <strong>${escapeHtml(company.name as string)}</strong> wurde soeben das Startpasswort durch ein eigenes Passwort ersetzt.</p><p>Wart das nicht ihr, wendet euch bitte sofort an den Betreiber.</p>`,
            }),
          });
          await flushOutboxSafely(supabaseAdmin as never, sendEmail);
        },
      },
      data,
    );
  });
