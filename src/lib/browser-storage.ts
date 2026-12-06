/**
 * Liefert den Speicher nur, wenn er wirklich benutzbar ist. In eingebetteten Seiten (iframe auf einer fremden
 * Website) sperren manche Browser den Zugriff auf localStorage und werfen dabei einen Fehler. Ohne diese
 * Prüfung würde das eingebettete Anfrage-Formular beim Start abstürzen; mit undefined nutzt Supabase
 * stattdessen einen Speicher im Arbeitsspeicher.
 */
export function pickStorage(get: () => Storage): Storage | undefined {
  try {
    const storage = get();
    const probe = "__greendesk_probe__";
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return storage;
  } catch {
    return undefined;
  }
}
