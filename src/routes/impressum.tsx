import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, LegalSection } from "@/components/legal-page";
import { BRAND_NAME } from "@/lib/brand";

export const Route = createFileRoute("/impressum")({
  head: () => ({ meta: [{ title: `Impressum – ${BRAND_NAME}` }] }),
  component: Impressum,
});

function Impressum() {
  return (
    <LegalPage title="Impressum">
      <LegalSection title="Angaben zum Betreiber">
        <p>[Name bzw. Firma]</p>
        <p>[Straße und Hausnummer]</p>
        <p>[PLZ und Ort]</p>
      </LegalSection>
      <LegalSection title="Kontakt">
        <p>[E-Mail-Adresse]</p>
        <p>[Telefonnummer, falls erforderlich]</p>
      </LegalSection>
      <LegalSection title="Weitere Angaben">
        <p>[Umsatzsteuer-Identifikationsnummer, Registereintrag, Vertretungsberechtigte und weitere Pflichtangaben ergänzen]</p>
      </LegalSection>
    </LegalPage>
  );
}
