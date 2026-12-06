// Server-only: Kunden einer Firma finden oder anlegen.
import { normalizeEmail } from "@/lib/customers";
import type { DbClient } from "@/lib/server/db";

/**
 * Liefert die ID des Kunden mit dieser E-Mail-Adresse in dieser Firma (ohne Rücksicht auf Groß- und
 * Kleinschreibung). Ein vorhandener Kunde wird nie überschrieben. Zwei Firmen haben nie denselben Kunden.
 */
export async function findOrCreateCustomer(
  db: DbClient,
  companyId: string,
  c: { name: string; email: string; phone?: string },
): Promise<string> {
  const key = normalizeEmail(c.email);
  const find = async () =>
    db.from("customers").select("id").eq("company_id", companyId).eq("email_key", key).maybeSingle();

  const existing = await find();
  if (existing.error) throw new Error(`Kunde konnte nicht gelesen werden: ${existing.error.message}`);
  if (existing.data) return existing.data.id as string;

  const inserted = await db
    .from("customers")
    .insert({ company_id: companyId, name: c.name, email: c.email.trim(), phone: c.phone ?? null })
    .select("id")
    .single();
  if (!inserted.error && inserted.data) return inserted.data.id as string;

  // Gleichzeitige Absendung derselben Person: der andere Aufruf war schneller → Kunde neu lesen.
  if (inserted.error?.code === "23505") {
    const again = await find();
    if (!again.error && again.data) return again.data.id as string;
  }
  throw new Error(`Kunde konnte nicht angelegt werden: ${inserted.error?.message ?? "keine Antwort"}`);
}
