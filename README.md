# GreenDesk

Kundenanfragen für Gartenbetriebe: Mehrere Firmen nutzen dieselbe Software, jede sieht nur die eigenen Kunden, Anfragen und Termine.
Der Name „GreenDesk“ ist ein Arbeitstitel und steht nur in `src/lib/brand.ts`.

## Was die Software kann

- Öffentliches Anfrage-Formular je Firma (`/anfrage/<firmenadresse>`), auch zum Einbinden in die eigene Website (Code unter *Einstellungen*).
- Posteingang mit den Fächern Offen, Zur Prüfung, Archiv und Papierkorb. Jede Anfrage liegt in genau einem Fach, nichts wird still verworfen.
- Anfragen von Hand erfassen, Status setzen, interne Notizen, Fotos, Antwort per E-Mail, Termine, Kundenliste.
- Betreiber-Bereich: Firmen anlegen und per E-Mail einladen, sperren und freigeben. Der Betreiber sieht keine Kundendaten der Firmen.

## Wichtige Regeln im Code

- **Firmen sind in der Datenbank getrennt** (Row-Level-Security in `supabase/migrations/20261201000100_rls.sql`), nicht nur in der Oberfläche.
- **Erst speichern, dann benachrichtigen.** Bestätigung und E-Mails laufen danach über die Warteschlange `email_outbox` mit Wiederholung. Fällt der E-Mail-Versand aus, bleibt die Anfrage gespeichert und sichtbar; der Posteingang zeigt dann einen Hinweis.
- **Spam und Doppelte werden markiert, nie verworfen.** Auffälliges landet im Fach *Zur Prüfung*.
- **Papierkorb 30 Tage.** Danach löscht `purge_expired_trash()` endgültig. Endgültig löschen vorher kann nur der Admin bewusst, es steht im Protokoll (`audit_log`).

## Einrichtung

1. **Pakete installieren:** `npm install`
2. **Supabase-Projekt anlegen** und die Dateien in `supabase/migrations/` der Reihe nach anwenden (mit der Supabase-CLI `supabase link` und `supabase db push` oder nacheinander im SQL-Editor).
3. **Anmelde-Adressen erlauben:** In Supabase unter *Authentication → URL Configuration* die *Site URL* auf `PUBLIC_SITE_URL` setzen und unter *Redirect URLs* `PUBLIC_SITE_URL/**` eintragen. Ohne das funktionieren Einladungs- und „Passwort vergessen“-Links nicht.
4. **Umgebungsvariablen:** `.env.example` nach `.env` kopieren und füllen (Supabase-Schlüssel, Resend-Schlüssel, `PUBLIC_SITE_URL`, `CRON_SECRET`).
5. **Ersten Betreiber anlegen:** In Supabase unter *Authentication* einen Nutzer anlegen, dann im SQL-Editor:

   ```sql
   insert into platform_operators (user_id)
   select id from auth.users where email = 'deine@adresse.de';
   ```

6. **Starten:** `npm run dev`, anmelden, unter *Betreiber* die erste Firma anlegen und einladen. Beim ersten Start erzeugt das Werkzeug `src/routeTree.gen.ts` selbst.
7. **Wiederholungen und Papierkorb regelmäßig anstoßen:** E-Mails werden sofort nach dem Speichern einer Anfrage und nach jeder Antwort versucht zu senden. Scheitert das (Dienst kurz nicht erreichbar), wiederholt der Cron-Aufruf es. Außerdem leert er den Papierkorb. Alle 5 Minuten diesen Aufruf senden (Supabase Cron mit `pg_net` oder ein beliebiger Cron-Dienst):

   ```bash
   curl -X POST https://deine-domain.example/api/cron/run -H "x-cron-secret: $CRON_SECRET"
   ```

   Ohne gesetztes `CRON_SECRET` bleibt der Endpunkt geschlossen. Ohne diesen Aufruf gibt es keine Wiederholungen: Eine Mail, die beim ersten Versuch scheitert, bleibt dann liegen.
8. **E-Mail-Absender:** Bei Resend die Domain verifizieren und `EMAIL_FROM_ADDRESS` setzen.

## Vor dem ersten Einsatz prüfen

Diese Befehle sind in der Entwicklungsumgebung dieses Projekts nicht gelaufen (kein Internet, kein PostgreSQL). Bitte einmal ausführen:

```bash
npm install
npm test            # Vitest, alle Logik-Tests
npm run lint
npm run build
bash supabase/tests/run.sh   # SQL-Tests der Firmentrennung (braucht lokales PostgreSQL mit psql)
```

Die Logik-Tests (`src/lib/__tests__`) liefen dort mit einem eigenen Mini-Runner, der die Vitest-Schreibweise nachahmt. Die Seiten, Server-Funktionen und die Datenbank wurden nur geschrieben, nicht ausgeführt.

## Datenbank-Typen

`src/integrations/supabase/types.ts` ist von Hand geschrieben. Nach Änderungen an der Datenbank neu erzeugen:

```bash
npx supabase gen types typescript --project-id <PROJEKT-ID> > src/integrations/supabase/types.ts
```

## Rechtliches (vor dem Start)

- `datenschutz` und `impressum` sind **Platzhalter**. Ein Anwalt muss sie prüfen und mit den echten Angaben füllen.
- Jede Firma ist für die Daten ihrer Kunden verantwortlich, der Betreiber ist ihr Dienstleister. Dafür braucht es voraussichtlich einen Vertrag zur Auftragsverarbeitung. Auch das gehört vor dem Start zum Anwalt.
- Jede Firma hinterlegt unter *Einstellungen* ihre eigenen Links zu Datenschutzerklärung und Impressum; das Formular verlinkt sie.

## Bekannte Grenzen der ersten Version

- Antworten von Kunden kommen per E-Mail bei der Firma an, nicht automatisch in die App (kein E-Mail-Eingang). Der Admin kann sie auf der Anfrage von Hand in den Verlauf eintragen.
- Pro Firma ein Admin-Login. Ein Nutzer gehört zu einer Firma; das Datenmodell (`company_members`) ist für Mitarbeiter vorbereitet.
- Keine Rechnungen, keine Zahlungen, kein Marktplatz.
- Leistungen können hinzugefügt, ein-/ausgeblendet und gelöscht, aber nicht umbenannt werden.

## Aufbau

- `src/lib`: reine Logik (Prüfung, Fächer, Status, Termine, Berliner Zeit) mit Tests; `*.functions.ts` sind die Server-Funktionen, `src/lib/server/*.server.ts` laufen nur auf dem Server.
- `src/routes`: Seiten. Öffentlich sind nur das Formular, Anmeldung, Datenschutz und Impressum (ein Test hält das fest).
- `supabase/migrations`, `supabase/tests`: Datenbank und SQL-Tests.
- `docs/superpowers/plans`: Verweis auf Design und Bauplan.
