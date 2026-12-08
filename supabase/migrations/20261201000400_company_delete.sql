-- GreenDesk: Eine Firma lässt sich samt Kunden und Anfragen löschen (z. B. von Hand im Table Editor).
-- Vorher verwies die Anfrage mit ON DELETE RESTRICT auf den Kunden. RESTRICT prüft sofort und scheiterte,
-- wenn beim Löschen der Firma die Kunden vor den Anfragen an der Reihe waren. Jetzt wird erst am Ende der
-- Transaktion geprüft: Ein einzelner Kunde, auf den noch Anfragen verweisen, bleibt weiterhin geschützt.
DO $$
DECLARE
  c text;
BEGIN
  SELECT conname INTO c
  FROM pg_constraint
  WHERE conrelid = 'public.inquiries'::regclass
    AND contype = 'f'
    AND confrelid = 'public.customers'::regclass;
  IF c IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.inquiries DROP CONSTRAINT %I', c);
  END IF;
END $$;

ALTER TABLE public.inquiries
  ADD CONSTRAINT inquiries_customer_fkey
  FOREIGN KEY (customer_id, company_id) REFERENCES public.customers (id, company_id)
  DEFERRABLE INITIALLY DEFERRED;
