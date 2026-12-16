-- Prüft, dass Firmen strikt getrennt sind. Jede Prüfung meldet PASS oder FAIL (siehe run.sh).
-- Zwei Firmen A und B mit je einem Admin und einer Anfrage, dazu ein Betreiber ohne Firma.

CREATE FUNCTION public.zz_check(label text, ok boolean) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF ok THEN RAISE NOTICE 'PASS %', label; ELSE RAISE NOTICE 'FAIL %', label; END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.zz_check(text, boolean) TO authenticated;

-- Meldet einen Nutzer an. Setzt beide Schreibweisen der Identität: die alte (request.jwt.claim.sub) und die
-- JSON-Form (request.jwt.claims). Je nach Version liest auth.uid() die eine oder die andere.
CREATE FUNCTION public.zz_login(uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, false);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', false);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
END $$;
GRANT EXECUTE ON FUNCTION public.zz_login(uuid) TO authenticated;

INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-0000-0000-00000000000a', 'a@firma-a.de'),
  ('10000000-0000-0000-0000-00000000000b', 'b@firma-b.de'),
  ('10000000-0000-0000-0000-00000000000c', 'betreiber@greendesk.de');
INSERT INTO public.companies (id, name, slug, contact_email) VALUES
  ('20000000-0000-0000-0000-00000000000a', 'Firma A', 'firma-a', 'a@firma-a.de'),
  ('20000000-0000-0000-0000-00000000000b', 'Firma B', 'firma-b', 'b@firma-b.de');
INSERT INTO public.company_members (company_id, user_id) VALUES
  ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000b');
INSERT INTO public.platform_operators (user_id) VALUES ('10000000-0000-0000-0000-00000000000c');
INSERT INTO public.customers (id, company_id, name, email) VALUES
  ('30000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 'Kunde A', 'X@y.de'),
  ('30000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b', 'Kunde B', 'x@y.de');
INSERT INTO public.inquiries (id, company_id, customer_id, reference, description) VALUES
  ('40000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', 'A-1', 'Hecke schneiden'),
  ('40000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-00000000000b', 'B-1', 'Rasen mähen');

-- Dieselbe E-Mail in Firma A und B ist erlaubt (siehe oben). In derselben Firma nur einmal, auch bei anderer Schreibweise.
DO $$
BEGIN
  BEGIN
    INSERT INTO public.customers (company_id, name, email)
    VALUES ('20000000-0000-0000-0000-00000000000a', 'Doppelt', 'x@Y.de');
    PERFORM public.zz_check('gleiche E-Mail in anderer Schreibweise in derselben Firma scheitert', false);
  EXCEPTION WHEN unique_violation THEN
    PERFORM public.zz_check('gleiche E-Mail in anderer Schreibweise in derselben Firma scheitert', true);
  END;
END $$;

-- Eine Anfrage darf nicht auf einen Kunden einer anderen Firma zeigen.
DO $$
BEGIN
  -- Der Fremdschlüssel wird erst am Transaktionsende geprüft (Migration 0400); hier sofort prüfen.
  SET CONSTRAINTS ALL IMMEDIATE;
  BEGIN
    INSERT INTO public.inquiries (company_id, customer_id, reference, description)
    VALUES ('20000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000b', 'A-2', 'x');
    PERFORM public.zz_check('Anfrage mit Kunde einer fremden Firma scheitert', false);
  EXCEPTION WHEN foreign_key_violation THEN
    PERFORM public.zz_check('Anfrage mit Kunde einer fremden Firma scheitert', true);
  END;
END $$;

-- ===== Admin von Firma A =====
SET ROLE authenticated;
SELECT public.zz_login('10000000-0000-0000-0000-00000000000a');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.inquiries;
  PERFORM public.zz_check('Admin A sieht genau 1 Anfrage', n = 1);
  SELECT count(*) INTO n FROM public.inquiries WHERE company_id = '20000000-0000-0000-0000-00000000000b';
  PERFORM public.zz_check('Admin A sieht 0 Anfragen von B', n = 0);
  SELECT count(*) INTO n FROM public.customers WHERE company_id = '20000000-0000-0000-0000-00000000000b';
  PERFORM public.zz_check('Admin A sieht 0 Kunden von B', n = 0);
  SELECT count(*) INTO n FROM public.companies;
  PERFORM public.zz_check('Admin A sieht nur die eigene Firma', n = 1);
END $$;

DO $$
DECLARE n int;
BEGIN
  WITH u AS (
    UPDATE public.inquiries SET description = 'gehackt'
    WHERE id = '40000000-0000-0000-0000-00000000000b' RETURNING 1
  ) SELECT count(*) INTO n FROM u;
  PERFORM public.zz_check('Admin A ändert 0 Zeilen von B', n = 0);
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO public.inquiries (company_id, customer_id, reference, description)
    VALUES ('20000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-00000000000b', 'B-2', 'x');
    PERFORM public.zz_check('Admin A kann nicht in Firma B einfügen', false);
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.zz_check('Admin A kann nicht in Firma B einfügen', true);
  END;
END $$;

DO $$
BEGIN
  BEGIN
    UPDATE public.companies SET status = 'suspended' WHERE id = '20000000-0000-0000-0000-00000000000a';
    PERFORM public.zz_check('Admin A kann den Firmenstatus nicht ändern', false);
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM public.zz_check('Admin A kann den Firmenstatus nicht ändern', true);
  END;
END $$;

DO $$
DECLARE n int;
BEGIN
  UPDATE public.companies SET name = 'Firma A neu' WHERE id = '20000000-0000-0000-0000-00000000000a';
  SELECT count(*) INTO n FROM public.companies WHERE name = 'Firma A neu';
  PERFORM public.zz_check('Admin A darf den Firmennamen ändern', n = 1);
END $$;

DO $$
DECLARE n int;
BEGIN
  WITH d AS (
    DELETE FROM public.inquiries WHERE id = '40000000-0000-0000-0000-00000000000a' RETURNING 1
  ) SELECT count(*) INTO n FROM d;
  PERFORM public.zz_check('Löschen ohne Papierkorb löscht 0 Zeilen', n = 0);
END $$;

DO $$
DECLARE n int;
BEGIN
  UPDATE public.inquiries SET deleted_at = now() WHERE id = '40000000-0000-0000-0000-00000000000a';
  WITH d AS (
    DELETE FROM public.inquiries WHERE id = '40000000-0000-0000-0000-00000000000a' RETURNING 1
  ) SELECT count(*) INTO n FROM d;
  PERFORM public.zz_check('Löschen im Papierkorb löscht die Zeile', n = 1);
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO public.audit_log (company_id, action) VALUES ('20000000-0000-0000-0000-00000000000a', 'x');
    PERFORM public.zz_check('Admin A kann das Protokoll nicht beschreiben', false);
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM public.zz_check('Admin A kann das Protokoll nicht beschreiben', true);
  END;
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO public.email_outbox (company_id, to_email, subject, html)
    VALUES ('20000000-0000-0000-0000-00000000000a', 'x@y.de', 's', 'h');
    PERFORM public.zz_check('Admin A kann die E-Mail-Warteschlange nicht beschreiben', false);
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM public.zz_check('Admin A kann die E-Mail-Warteschlange nicht beschreiben', true);
  END;
END $$;

-- ===== Betreiber (ohne Firma) =====
SELECT public.zz_login('10000000-0000-0000-0000-00000000000c');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.companies;
  PERFORM public.zz_check('Betreiber sieht beide Firmen', n = 2);
  SELECT count(*) INTO n FROM public.inquiries;
  PERFORM public.zz_check('Betreiber sieht 0 Anfragen', n = 0);
  SELECT count(*) INTO n FROM public.customers;
  PERFORM public.zz_check('Betreiber sieht 0 Kunden', n = 0);
  SELECT count(*) INTO n FROM public.platform_operators;
  PERFORM public.zz_check('Betreiber sieht seine eigene Betreiber-Zeile', n = 1);
END $$;

-- ===== Fremder Nutzer ohne Firma und ohne Betreiberrechte =====
SELECT public.zz_login('10000000-0000-0000-0000-0000000000ff');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.companies;
  PERFORM public.zz_check('Unbekannter Nutzer sieht keine Firma', n = 0);
  SELECT count(*) INTO n FROM public.inquiries;
  PERFORM public.zz_check('Unbekannter Nutzer sieht keine Anfrage', n = 0);
END $$;

-- ===== anon =====
RESET ROLE;
SET ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM public.inquiries;
    PERFORM public.zz_check('anon hat keinen Zugriff auf Anfragen', false);
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM public.zz_check('anon hat keinen Zugriff auf Anfragen', true);
  END;
END $$;
RESET ROLE;
