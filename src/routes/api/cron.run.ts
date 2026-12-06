import { createFileRoute } from "@tanstack/react-router";

/**
 * Wird alle paar Minuten von außen aufgerufen (Supabase Cron oder ein Cron-Dienst):
 *   POST /api/cron/run   Header: x-cron-secret: <CRON_SECRET>
 * Versendet fällige E-Mails aus der Warteschlange und leert den Papierkorb (30 Tage).
 */
export const Route = createFileRoute("/api/cron/run")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isAuthorizedCron } = await import("@/lib/server/cron-auth");
        const secret = typeof process !== "undefined" ? process.env.CRON_SECRET : undefined;
        if (!secret) return Response.json({ ok: false, error: "CRON_SECRET ist nicht gesetzt" }, { status: 503 });
        if (!isAuthorizedCron(request.headers.get("x-cron-secret"), secret)) {
          return Response.json({ ok: false, error: "Nicht erlaubt" }, { status: 401 });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { processOutbox } = await import("@/lib/server/outbox.server");
        const { sendEmail } = await import("@/lib/server/email.server");
        try {
          const outbox = await processOutbox(supabaseAdmin, sendEmail, new Date());
          // Der Papierkorb-Aufräumer ist unabhängig vom E-Mail-Versand: sein Fehler stoppt den Lauf nicht.
          const { data: purged, error: purgeError } = await supabaseAdmin.rpc("purge_expired_trash");
          if (purgeError) console.error("[cron] Papierkorb nicht geleert:", purgeError.message);
          return Response.json({ ok: true, outbox, trashPurged: purged ?? 0 });
        } catch (e) {
          console.error("[cron] Lauf fehlgeschlagen:", (e as Error).message);
          return Response.json({ ok: false, error: "Lauf fehlgeschlagen" }, { status: 500 });
        }
      },
    },
  },
});
