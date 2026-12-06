-- Prüft das automatische Leeren des Papierkorbs nach 30 Tagen.
CREATE FUNCTION public.zz_check(label text, ok boolean) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF ok THEN RAISE NOTICE 'PASS %', label; ELSE RAISE NOTICE 'FAIL %', label; END IF;
END $$;

INSERT INTO public.companies (id, name, slug, contact_email)
VALUES ('20000000-0000-0000-0000-00000000000a', 'Firma A', 'firma-a', 'a@firma-a.de');
INSERT INTO public.customers (id, company_id, name, email)
VALUES ('30000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 'Kunde A', 'k@a.de');
INSERT INTO public.inquiries (id, company_id, customer_id, reference, description, deleted_at) VALUES
  ('40000000-0000-0000-0000-000000000031', '20000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', 'R-31', 'alt', now() - interval '31 days'),
  ('40000000-0000-0000-0000-000000000029', '20000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', 'R-29', 'frisch gelöscht', now() - interval '29 days'),
  ('40000000-0000-0000-0000-000000000000', '20000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', 'R-00', 'nie gelöscht', NULL);

DO $$
DECLARE n int; left_over int;
BEGIN
  SELECT public.purge_expired_trash() INTO n;
  PERFORM public.zz_check('genau eine Anfrage wurde entfernt', n = 1);
  SELECT count(*) INTO left_over FROM public.inquiries WHERE reference = 'R-31';
  PERFORM public.zz_check('vor 31 Tagen gelöschte Anfrage ist weg', left_over = 0);
  SELECT count(*) INTO left_over FROM public.inquiries WHERE reference IN ('R-29', 'R-00');
  PERFORM public.zz_check('vor 29 Tagen gelöschte und nie gelöschte Anfrage bleiben', left_over = 2);
  SELECT count(*) INTO left_over FROM public.audit_log WHERE action = 'trash_purged' AND company_id = '20000000-0000-0000-0000-00000000000a';
  PERFORM public.zz_check('die Löschung steht im Protokoll', left_over = 1);
END $$;

-- Normale Nutzer dürfen die Funktion nicht aufrufen.
SET ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.purge_expired_trash();
    PERFORM public.zz_check('authenticated darf den Papierkorb nicht leeren', false);
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM public.zz_check('authenticated darf den Papierkorb nicht leeren', true);
  END;
END $$;
RESET ROLE;
