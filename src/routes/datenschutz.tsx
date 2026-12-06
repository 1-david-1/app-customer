import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, LegalSection } from "@/components/legal-page";
import { BRAND_NAME } from "@/lib/brand";

export const Route = createFileRoute("/datenschutz")({
  head: () => ({ meta: [{ title: `Datenschutz – ${BRAND_NAME}` }] }),
  component: Datenschutz,
});

function Datenschutz() {
  return (
    <LegalPage title="Datenschutzerklärung">
      <LegalSection title="1. Verantwortlicher und Dienstleister">
        <p>
          Für die Software {BRAND_NAME} ist [Name und Anschrift des Betreibers] verantwortlich. Kundenanfragen, die über das Formular
          einer Firma eingehen, verarbeitet die jeweilige Firma als Verantwortliche; der Betreiber handelt dabei in ihrem Auftrag. Jede
          Firma stellt dafür eine eigene Datenschutzerklärung bereit, auf die das Formular verweist.
        </p>
      </LegalSection>
      <LegalSection title="2. Welche Daten verarbeitet werden">
        <p>
          Bei einer Anfrage: Name, E-Mail-Adresse, optional Telefonnummer, Adresse, Wunschzeitraum, Beschreibung und Fotos. Für die
          Absicherung des Formulars wird die IP-Adresse nur in verkürzter, nicht rückführbarer Form (Hashwert) kurzzeitig zur
          Begrenzung von Absendungen verwendet. [Weitere Angaben ergänzen]
        </p>
      </LegalSection>
      <LegalSection title="3. Zweck und Rechtsgrundlage">
        <p>[Bearbeitung der Anfrage und Kontaktaufnahme durch die Firma; Rechtsgrundlage ergänzen]</p>
      </LegalSection>
      <LegalSection title="4. Empfänger und eingesetzte Dienste">
        <p>
          Datenbank und Anmeldung: [Anbieter und Standort eintragen, z. B. Supabase]. E-Mail-Versand: [Anbieter eintragen, z. B. Resend].
          Hosting: [Anbieter eintragen]. [Verträge zur Auftragsverarbeitung und Drittlandübermittlung prüfen]
        </p>
      </LegalSection>
      <LegalSection title="5. Speicherdauer">
        <p>
          Anfragen bleiben gespeichert, bis die Firma sie löscht. Gelöschte Anfragen liegen 30 Tage im Papierkorb und werden danach
          endgültig entfernt. [Aufbewahrungsfristen der Firmen ergänzen]
        </p>
      </LegalSection>
      <LegalSection title="6. Ihre Rechte">
        <p>[Auskunft, Berichtigung, Löschung, Einschränkung, Widerspruch, Übertragbarkeit und Beschwerderecht ergänzen. Anfragen zur Löschung richten Sie an die Firma, bei der Sie angefragt haben.]</p>
      </LegalSection>
      <LegalSection title="7. Kontakt">
        <p>[E-Mail-Adresse für Datenschutzfragen]</p>
      </LegalSection>
    </LegalPage>
  );
}
