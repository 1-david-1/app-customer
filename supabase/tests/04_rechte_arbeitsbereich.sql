-- Prüft Rollen und Rechte (RBAC), die Firmentrennung der neuen Tabellen, den Admin ohne Zugriff auf Endkunden
-- und den erzwungenen Passwortwechsel. Jede Prüfung meldet PASS oder FAIL (siehe run.sh).

CREATE FUNCTION public.zz_check(label text, ok boolean) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF ok THEN RAISE NOTICE 'PASS %', label; ELSE RAISE NOTICE 'FAIL %', label; END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.zz_check(text, boolean) TO authenticated;

CREATE FUNCTION public.zz_login(uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, false);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', false);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
END $$;
GRANT EXECUTE ON FUNCTION public.zz_login(uuid) TO authenticated;

-- Firma A (Nutzer a), Firma B (Nutzer b), Firma P (Nutzer p muss das Passwort noch ändern), Admin c ohne Firma.
INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-0000-0000-00000000000a', 'a@firma-a.de'),
  ('10000000-0000-0000-0000-00000000000b', 'b@firma-b.de'),
  ('10000000-0000-0000-0000-00000000000d', 'p@firma-p.de'),
  ('10000000-0000-0000-0000-00000000000e', 'frei@example.de'),
  ('10000000-0000-0000-0000-00000000000c', 'admin@greendesk.de');
INSERT INTO public.companies (id, name, slug, contact_email) VALUES
  ('20000000-0000-0000-0000-00000000000a', 'Firma A', 'firma-a', 'a@firma-a.de'),
  ('20000000-0000-0000-0000-00000000000b', 'Firma B', 'firma-b', 'b@firma-b.de'),
  ('20000000-0000-0000-0000-00000000000d', 'Firma P', 'firma-p', 'p@firma-p.de');
INSERT INTO public.company_members (company_id, user_id, must_change_password) VALUES
  ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', false),
  ('20000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000b', false),
  ('20000000-0000-0000-0000-00000000000d', '10000000-0000-0000-0000-00000000000d', true);
INSERT INTO public.platform_operators (user_id) VALUES ('10000000-0000-0000-0000-00000000000c');

INSERT INTO public.customers (id, company_id, name, email) VALUES
  ('30000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 'Kunde A', 'k@a.de'),
  ('30000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b', 'Kunde B', 'k@b.de');
INSERT INTO public.categories (id, company_id, name) VALUES
  ('50000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 'Stammkunden'),
  ('50000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b', 'Stammkunden');
INSERT INTO public.customer_categories (company_id, customer_id, category_id) VALUES
  ('20000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-00000000000a'),
  ('20000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-00000000000b', '50000000-0000-0000-0000-00000000000b');
INSERT INTO public.customer_images (company_id, customer_id, storage_path) VALUES
  ('20000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a/30000000-0000-0000-0000-00000000000a/x.jpg'),
  ('20000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b/30000000-0000-0000-0000-00000000000b/y.jpg');
INSERT INTO public.customer_messages (company_id, customer_id, subject, body) VALUES
  ('20000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', 'Hallo', 'Text'),
  ('20000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-00000000000b', 'Hallo', 'Text');
INSERT INTO public.employees (id, company_id, name) VALUES
  ('60000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 'Mitarbeiter A'),
  ('60000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b', 'Mitarbeiter B');
INSERT INTO public.employee_assignments (company_id, employee_id, title, starts_at, ends_at) VALUES
  ('20000000-0000-0000-0000-00000000000a', '60000000-0000-0000-0000-00000000000a', 'Hecke', now(), now() + interval '2 hours'),
  ('20000000-0000-0000-0000-00000000000b', '60000000-0000-0000-0000-00000000000b', 'Rasen', now(), now() + interval '2 hours');
INSERT INTO public.employee_absences (company_id, employee_id, starts_on, ends_on) VALUES
  ('20000000-0000-0000-0000-00000000000a', '60000000-0000-0000-0000-00000000000a', current_date + 10, current_date + 12),
  ('20000000-0000-0000-0000-00000000000b', '60000000-0000-0000-0000-00000000000b', current_date + 10, current_date + 12);
INSERT INTO public.payments (id, company_id, direction, amount_cents, occurred_on) VALUES
  ('70000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000a', 'income', 10000, current_date),
  ('70000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-00000000000b', 'income', 20000, current_date);

-- ===== Grundlagen (als Superuser) =====
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.company_settings;
  PERFORM public.zz_check('Jede neue Firma bekommt automatisch eine Einstellungszeile', n = 3);
  SELECT count(*) INTO n FROM public.company_settings WHERE messaging_enabled;
  PERFORM public.zz_check('Kunden anschreiben ist standardmäßig aus', n = 0);
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO public.company_members (company_id, user_id, role)
    VALUES ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000e', 'platform_admin');
    PERFORM public.zz_check('Ein Firmenzugang kann nicht die Admin-Rolle bekommen', false);
  EXCEPTION WHEN foreign_key_violation THEN
    PERFORM public.zz_check('Ein Firmenzugang kann nicht die Admin-Rolle bekommen', true);
  END;
  BEGIN
    INSERT INTO public.platform_operators (user_id, role) VALUES ('10000000-0000-0000-0000-00000000000a', 'company_user');
    PERFORM public.zz_check('Ein Admin-Zugang kann nicht die Firmenrolle bekommen', false);
  EXCEPTION WHEN foreign_key_violation THEN
    PERFORM public.zz_check('Ein Admin-Zugang kann nicht die Firmenrolle bekommen', true);
  END;
  BEGIN
    INSERT INTO public.company_members (company_id, user_id)
    VALUES ('20000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000a');
    PERFORM public.zz_check('Ein Nutzer gehört nur zu einer Firma', false);
  EXCEPTION WHEN unique_violation THEN
    PERFORM public.zz_check('Ein Nutzer gehört nur zu einer Firma', true);
  END;
  BEGIN
    INSERT INTO public.categories (company_id, name) VALUES ('20000000-0000-0000-0000-00000000000a', 'STAMMKUNDEN');
    PERFORM public.zz_check('Kategorienamen sind je Firma eindeutig (Groß-/Kleinschreibung egal)', false);
  EXCEPTION WHEN unique_violation THEN
    PERFORM public.zz_check('Kategorienamen sind je Firma eindeutig (Groß-/Kleinschreibung egal)', true);
  END;
  BEGIN
    INSERT INTO public.employee_assignments (company_id, employee_id, title, starts_at, ends_at)
    VALUES ('20000000-0000-0000-0000-00000000000a', '60000000-0000-0000-0000-00000000000b', 'x', now(), now() + interval '1 hour');
    PERFORM public.zz_check('Einsatz mit Mitarbeiter einer fremden Firma scheitert', false);
  EXCEPTION WHEN foreign_key_violation THEN
    PERFORM public.zz_check('Einsatz mit Mitarbeiter einer fremden Firma scheitert', true);
  END;
  BEGIN
    INSERT INTO public.payments (company_id, direction, amount_cents, occurred_on, customer_id)
    VALUES ('20000000-0000-0000-0000-00000000000a', 'income', 100, current_date, '30000000-0000-0000-0000-00000000000b');
    PERFORM public.zz_check('Zahlung mit Kunde einer fremden Firma scheitert', false);
  EXCEPTION WHEN foreign_key_violation THEN
    PERFORM public.zz_check('Zahlung mit Kunde einer fremden Firma scheitert', true);
  END;
END $$;

-- ===== Firmenbenutzer von Firma A =====
SET ROLE authenticated;
SELECT public.zz_login('10000000-0000-0000-0000-00000000000a');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.employees;
  PERFORM public.zz_check('A sieht genau 1 Mitarbeiter (eigene Firma)', n = 1);
  SELECT count(*) INTO n FROM public.employee_assignments;
  PERFORM public.zz_check('A sieht genau 1 Einsatz', n = 1);
  SELECT count(*) INTO n FROM public.employee_absences;
  PERFORM public.zz_check('A sieht genau 1 Abwesenheit', n = 1);
  SELECT count(*) INTO n FROM public.payments;
  PERFORM public.zz_check('A sieht genau 1 Zahlung', n = 1);
  SELECT count(*) INTO n FROM public.categories;
  PERFORM public.zz_check('A sieht genau 1 Kategorie', n = 1);
  SELECT count(*) INTO n FROM public.customer_categories;
  PERFORM public.zz_check('A sieht genau 1 Kategoriezuordnung', n = 1);
  SELECT count(*) INTO n FROM public.customer_images;
  PERFORM public.zz_check('A sieht genau 1 Kundenbild', n = 1);
  SELECT count(*) INTO n FROM public.customer_messages;
  PERFORM public.zz_check('A sieht genau 1 Kundennachricht', n = 1);
  SELECT count(*) INTO n FROM public.company_settings;
  PERFORM public.zz_check('A sieht genau 1 Einstellungszeile', n = 1);
  SELECT count(*) INTO n FROM public.payments WHERE company_id = '20000000-0000-0000-0000-00000000000b';
  PERFORM public.zz_check('A sieht 0 Zahlungen von B', n = 0);
END $$;

DO $$
DECLARE n int;
BEGIN
  WITH u AS (UPDATE public.payments SET amount_cents = 1 WHERE id = '70000000-0000-0000-0000-00000000000b' RETURNING 1)
  SELECT count(*) INTO n FROM u;
  PERFORM public.zz_check('A ändert 0 Zahlungen von B', n = 0);
  WITH d AS (DELETE FROM public.employees WHERE id = '60000000-0000-0000-0000-00000000000b' RETURNING 1)
  SELECT count(*) INTO n FROM d;
  PERFORM public.zz_check('A löscht 0 Mitarbeiter von B', n = 0);
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO public.employees (company_id, name) VALUES ('20000000-0000-0000-0000-00000000000b', 'Eindringling');
    PERFORM public.zz_check('A kann keinen Mitarbeiter in Firma B anlegen', false);
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.zz_check('A kann keinen Mitarbeiter in Firma B anlegen', true);
  END;
  INSERT INTO public.payments (company_id, direction, amount_cents, occurred_on)
  VALUES ('20000000-0000-0000-0000-00000000000a', 'expense', 2500, current_date);
  PERFORM public.zz_check('A darf in der eigenen Firma eine Zahlung anlegen', true);
  BEGIN
    UPDATE public.company_members SET must_change_password = false;
    PERFORM public.zz_check('Firmenbenutzer können den Passwort-Zwang nicht selbst aufheben', false);
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM public.zz_check('Firmenbenutzer können den Passwort-Zwang nicht selbst aufheben', true);
  END;
  BEGIN
    INSERT INTO public.customer_messages (company_id, customer_id, subject, body)
    VALUES ('20000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-00000000000a', 's', 'b');
    PERFORM public.zz_check('Nachrichten schreibt nur der Server (nicht der Nutzer)', false);
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM public.zz_check('Nachrichten schreibt nur der Server (nicht der Nutzer)', true);
  END;
  BEGIN
    UPDATE public.company_settings SET messaging_enabled = true WHERE company_id = '20000000-0000-0000-0000-00000000000b';
    PERFORM public.zz_check('A kann die Einstellungen von B nicht ändern', (SELECT count(*) FROM public.company_settings WHERE messaging_enabled) = 0);
  END;
END $$;

DO $$
BEGIN
  PERFORM public.zz_check('has_company_permission(A, finance.read) ist true für A', public.has_company_permission('20000000-0000-0000-0000-00000000000a', 'finance.read'));
  PERFORM public.zz_check('has_company_permission(B, finance.read) ist false für A', NOT public.has_company_permission('20000000-0000-0000-0000-00000000000b', 'finance.read'));
  PERFORM public.zz_check('Firmenbenutzer hat kein Admin-Recht companies.manage', NOT public.has_platform_permission('companies.manage'));
END $$;

-- ===== Rechte hängen an der Rolle: Recht entziehen wirkt sofort für alle Nutzer dieser Rolle =====
RESET ROLE;
DELETE FROM public.role_permissions WHERE role = 'company_user' AND permission = 'finance.write';
SET ROLE authenticated;
SELECT public.zz_login('10000000-0000-0000-0000-00000000000a');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.payments;
  PERFORM public.zz_check('Ohne finance.write kann die Rolle weiter lesen', n = 2);
  BEGIN
    INSERT INTO public.payments (company_id, direction, amount_cents, occurred_on)
    VALUES ('20000000-0000-0000-0000-00000000000a', 'income', 100, current_date);
    PERFORM public.zz_check('Ohne finance.write kann die Rolle keine Zahlung anlegen', false);
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.zz_check('Ohne finance.write kann die Rolle keine Zahlung anlegen', true);
  END;
  WITH u AS (UPDATE public.payments SET amount_cents = 1 RETURNING 1) SELECT count(*) INTO n FROM u;
  PERFORM public.zz_check('Ohne finance.write ändert die Rolle keine Zahlung', n = 0);
END $$;

RESET ROLE;
INSERT INTO public.role_permissions (role, permission) VALUES ('company_user', 'finance.write');

-- ===== Admin (ohne Firma): nur Firmen-Datensätze =====
SET ROLE authenticated;
SELECT public.zz_login('10000000-0000-0000-0000-00000000000c');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.companies;
  PERFORM public.zz_check('Admin sieht alle 3 Firmen', n = 3);
  SELECT count(*) INTO n FROM public.customers;
  PERFORM public.zz_check('Admin sieht 0 Kunden', n = 0);
  SELECT count(*) INTO n FROM public.inquiries;
  PERFORM public.zz_check('Admin sieht 0 Anfragen', n = 0);
  SELECT count(*) INTO n FROM public.employees;
  PERFORM public.zz_check('Admin sieht 0 Mitarbeiter', n = 0);
  SELECT count(*) INTO n FROM public.employee_assignments;
  PERFORM public.zz_check('Admin sieht 0 Einsätze', n = 0);
  SELECT count(*) INTO n FROM public.employee_absences;
  PERFORM public.zz_check('Admin sieht 0 Abwesenheiten', n = 0);
  SELECT count(*) INTO n FROM public.payments;
  PERFORM public.zz_check('Admin sieht 0 Zahlungen', n = 0);
  SELECT count(*) INTO n FROM public.categories;
  PERFORM public.zz_check('Admin sieht 0 Kategorien', n = 0);
  SELECT count(*) INTO n FROM public.customer_categories;
  PERFORM public.zz_check('Admin sieht 0 Kategoriezuordnungen', n = 0);
  SELECT count(*) INTO n FROM public.customer_images;
  PERFORM public.zz_check('Admin sieht 0 Kundenbilder', n = 0);
  SELECT count(*) INTO n FROM public.customer_messages;
  PERFORM public.zz_check('Admin sieht 0 Kundennachrichten', n = 0);
  SELECT count(*) INTO n FROM public.company_settings;
  PERFORM public.zz_check('Admin sieht 0 Firmeneinstellungen (Kapazität, Nachrichten)', n = 0);
  SELECT count(*) INTO n FROM public.company_members;
  PERFORM public.zz_check('Admin sieht 0 Firmenzugänge über den Nutzerzugriff', n = 0);
  PERFORM public.zz_check('Admin hat das Recht companies.manage', public.has_platform_permission('companies.manage'));
  PERFORM public.zz_check('Admin hat kein Firmenrecht customers.read in Firma A', NOT public.has_company_permission('20000000-0000-0000-0000-00000000000a', 'customers.read'));
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO public.payments (company_id, direction, amount_cents, occurred_on)
    VALUES ('20000000-0000-0000-0000-00000000000a', 'income', 100, current_date);
    PERFORM public.zz_check('Admin kann keine Zahlung in einer Firma anlegen', false);
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.zz_check('Admin kann keine Zahlung in einer Firma anlegen', true);
  END;
  BEGIN
    INSERT INTO public.customers (company_id, name, email) VALUES ('20000000-0000-0000-0000-00000000000a', 'X', 'x@x.de');
    PERFORM public.zz_check('Admin kann keinen Kunden in einer Firma anlegen', false);
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.zz_check('Admin kann keinen Kunden in einer Firma anlegen', true);
  END;
END $$;

-- ===== Nutzer, der das Startpasswort noch ändern muss =====
SELECT public.zz_login('10000000-0000-0000-0000-00000000000d');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.company_members;
  PERFORM public.zz_check('Wer das Passwort ändern muss, sieht die eigene Zugangszeile', n = 1);
  SELECT count(*) INTO n FROM public.companies;
  PERFORM public.zz_check('Wer das Passwort ändern muss, sieht keine Firma', n = 0);
  PERFORM public.zz_check('password_change_pending ist true', public.password_change_pending());
  PERFORM public.zz_check('has_company_permission ist bis zum Wechsel false', NOT public.has_company_permission('20000000-0000-0000-0000-00000000000d', 'company.read'));
  BEGIN
    INSERT INTO public.employees (company_id, name) VALUES ('20000000-0000-0000-0000-00000000000d', 'Zu früh');
    PERFORM public.zz_check('Vor dem Passwortwechsel kann nichts angelegt werden', false);
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.zz_check('Vor dem Passwortwechsel kann nichts angelegt werden', true);
  END;
END $$;

-- Nach dem Wechsel (Server setzt das Flag mit der Service-Rolle) gelten die normalen Rechte.
RESET ROLE;
UPDATE public.company_members SET must_change_password = false WHERE user_id = '10000000-0000-0000-0000-00000000000d';
SET ROLE authenticated;
SELECT public.zz_login('10000000-0000-0000-0000-00000000000d');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.companies;
  PERFORM public.zz_check('Nach dem Passwortwechsel sieht der Nutzer die eigene Firma', n = 1);
  INSERT INTO public.employees (company_id, name) VALUES ('20000000-0000-0000-0000-00000000000d', 'Jetzt erlaubt');
  PERFORM public.zz_check('Nach dem Passwortwechsel kann der Nutzer arbeiten', true);
END $$;

-- ===== Gesperrte Firma: nur noch der eigene Firmensatz ist lesbar =====
RESET ROLE;
UPDATE public.companies SET status = 'suspended' WHERE id = '20000000-0000-0000-0000-00000000000a';
SET ROLE authenticated;
SELECT public.zz_login('10000000-0000-0000-0000-00000000000a');

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.companies WHERE id = '20000000-0000-0000-0000-00000000000a';
  PERFORM public.zz_check('Gesperrte Firma kann den eigenen Status noch lesen', n = 1);
  SELECT count(*) INTO n FROM public.employees;
  PERFORM public.zz_check('Gesperrte Firma sieht keine Mitarbeiter mehr', n = 0);
  SELECT count(*) INTO n FROM public.customers;
  PERFORM public.zz_check('Gesperrte Firma sieht keine Kunden mehr', n = 0);
END $$;

-- ===== Firma löschen: alles Neue verschwindet mit =====
RESET ROLE;
DELETE FROM public.companies WHERE id = '20000000-0000-0000-0000-00000000000a';
DO $$
DECLARE n int;
BEGIN
  SELECT (SELECT count(*) FROM public.employees WHERE company_id = '20000000-0000-0000-0000-00000000000a')
       + (SELECT count(*) FROM public.employee_assignments WHERE company_id = '20000000-0000-0000-0000-00000000000a')
       + (SELECT count(*) FROM public.employee_absences WHERE company_id = '20000000-0000-0000-0000-00000000000a')
       + (SELECT count(*) FROM public.payments WHERE company_id = '20000000-0000-0000-0000-00000000000a')
       + (SELECT count(*) FROM public.categories WHERE company_id = '20000000-0000-0000-0000-00000000000a')
       + (SELECT count(*) FROM public.customer_categories WHERE company_id = '20000000-0000-0000-0000-00000000000a')
       + (SELECT count(*) FROM public.customer_images WHERE company_id = '20000000-0000-0000-0000-00000000000a')
       + (SELECT count(*) FROM public.customer_messages WHERE company_id = '20000000-0000-0000-0000-00000000000a')
       + (SELECT count(*) FROM public.company_settings WHERE company_id = '20000000-0000-0000-0000-00000000000a')
  INTO n;
  PERFORM public.zz_check('Beim Löschen der Firma verschwinden alle neuen Datensätze mit', n = 0);
END $$;
