-- Prüft, dass eine Firma samt Kunden und Anfragen gelöscht werden kann, ein einzelner Kunde mit Anfragen aber geschützt bleibt.
CREATE FUNCTION public.zz_check(label text, ok boolean) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF ok THEN RAISE NOTICE 'PASS %', label; ELSE RAISE NOTICE 'FAIL %', label; END IF;
END $$;

INSERT INTO public.companies (id, name, slug, contact_email)
VALUES ('20000000-0000-0000-0000-00000000000a', 'Firma A', 'firma-a', 'a@firma-a.de');
INSERT INTO public.customers (id, company_id, name, email)
VALUES ('30000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 'Kunde A', 'k@a.de');
INSERT INTO public.inquiries (id, company_id, customer_id, reference, description)
VALUES ('40000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', 'R-1', 'Hecke');
INSERT INTO public.inquiry_events (company_id, inquiry_id, type)
VALUES ('20000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-00000000000a', 'created');
INSERT INTO public.appointments (company_id, inquiry_id, starts_at, ends_at)
VALUES ('20000000-0000-0000-0000-00000000000a', '40000000-0000-0000-0000-00000000000a', now(), now() + interval '1 hour');

-- 1) Ein Kunde, auf den Anfragen verweisen, lässt sich nicht einzeln löschen.
DO $$
BEGIN
  SET CONSTRAINTS ALL IMMEDIATE;
  BEGIN
    DELETE FROM public.customers WHERE id = '30000000-0000-0000-0000-00000000000a';
    PERFORM public.zz_check('Kunde mit Anfragen lässt sich nicht einzeln löschen', false);
  EXCEPTION WHEN foreign_key_violation THEN
    PERFORM public.zz_check('Kunde mit Anfragen lässt sich nicht einzeln löschen', true);
  END;
END $$;

-- 2) Die ganze Firma lässt sich löschen; Kunden, Anfragen, Ereignisse und Termine verschwinden mit.
DELETE FROM public.companies WHERE id = '20000000-0000-0000-0000-00000000000a';

DO $$
DECLARE
  n int;
BEGIN
  SELECT (SELECT count(*) FROM public.customers)
       + (SELECT count(*) FROM public.inquiries)
       + (SELECT count(*) FROM public.inquiry_events)
       + (SELECT count(*) FROM public.appointments)
  INTO n;
  PERFORM public.zz_check('Firma samt Kunden, Anfragen, Ereignissen und Terminen gelöscht', n = 0);
END $$;
