-- GreenDesk: Rollen und Rechte (RBAC) und erzwungener Passwortwechsel.
--
-- Zwei Rollen:
--   platform_admin  Admin der Plattform. Darf nur Firmen-Datensätze verwalten (Firma anlegen, bearbeiten, sperren).
--                   Auf Kunden, Mitarbeiter, Aufträge und Finanzen einer Firma hat diese Rolle KEIN Recht.
--   company_user    Firmenbenutzer. Darf alles in der eigenen Firma, nichts in einer anderen.
-- Rechte hängen an Rollen (role_permissions), nicht an einzelnen Nutzern. Die Policies fragen
-- has_company_permission(firma, recht) bzw. has_platform_permission(recht).

CREATE TABLE public.app_roles (
  key text PRIMARY KEY,
  scope text NOT NULL CHECK (scope IN ('platform', 'company')),
  label text NOT NULL,
  UNIQUE (key, scope)
);

CREATE TABLE public.role_permissions (
  role text NOT NULL REFERENCES public.app_roles (key) ON DELETE CASCADE,
  permission text NOT NULL CHECK (permission ~ '^[a-z_]+\.[a-z_]+$'),
  PRIMARY KEY (role, permission)
);

INSERT INTO public.app_roles (key, scope, label) VALUES
  ('platform_admin', 'platform', 'Admin'),
  ('company_user', 'company', 'Firmenbenutzer');

-- Der Katalog steht auch in src/lib/rbac.ts; ein Test (rbac.test.ts) prüft, dass beide übereinstimmen.
INSERT INTO public.role_permissions (role, permission) VALUES
  ('platform_admin', 'companies.read'),
  ('platform_admin', 'companies.create'),
  ('platform_admin', 'companies.manage'),
  ('company_user', 'company.read'),
  ('company_user', 'settings.manage'),
  ('company_user', 'dashboard.customize'),
  ('company_user', 'customers.read'),
  ('company_user', 'customers.write'),
  ('company_user', 'categories.manage'),
  ('company_user', 'orders.read'),
  ('company_user', 'orders.write'),
  ('company_user', 'employees.read'),
  ('company_user', 'employees.write'),
  ('company_user', 'capacity.read'),
  ('company_user', 'finance.read'),
  ('company_user', 'finance.write'),
  ('company_user', 'messages.read'),
  ('company_user', 'messages.send'),
  ('company_user', 'audit.read');

ALTER TABLE public.app_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_roles, public.role_permissions FROM anon, authenticated;
GRANT SELECT ON public.app_roles, public.role_permissions TO authenticated;
GRANT ALL ON public.app_roles, public.role_permissions TO service_role;
CREATE POLICY "app_roles_read" ON public.app_roles FOR SELECT TO authenticated USING (true);
CREATE POLICY "role_permissions_read" ON public.role_permissions FOR SELECT TO authenticated USING (true);

-- ---------------------------------------------------------------------------
-- Zugänge bekommen Rollen aus app_roles. Die bisherige Rolle „admin“ der Firmenzugänge heißt jetzt company_user.
-- ---------------------------------------------------------------------------
ALTER TABLE public.company_members DROP CONSTRAINT IF EXISTS company_members_role_check;
UPDATE public.company_members SET role = 'company_user' WHERE role = 'admin';
ALTER TABLE public.company_members ALTER COLUMN role SET DEFAULT 'company_user';
-- role_scope zwingt dazu, dass ein Firmenzugang nur eine Firmenrolle haben kann (nie platform_admin).
ALTER TABLE public.company_members ADD COLUMN role_scope text GENERATED ALWAYS AS ('company') STORED;
ALTER TABLE public.company_members
  ADD CONSTRAINT company_members_role_fkey FOREIGN KEY (role, role_scope) REFERENCES public.app_roles (key, scope);
-- true, bis die Person nach der ersten Anmeldung ein eigenes Passwort gesetzt hat. Geschrieben wird nur mit der Service-Rolle.
ALTER TABLE public.company_members ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

ALTER TABLE public.platform_operators ADD COLUMN role text NOT NULL DEFAULT 'platform_admin';
ALTER TABLE public.platform_operators ADD COLUMN role_scope text GENERATED ALWAYS AS ('platform') STORED;
ALTER TABLE public.platform_operators
  ADD CONSTRAINT platform_operators_role_fkey FOREIGN KEY (role, role_scope) REFERENCES public.app_roles (key, scope);

-- Ein Firmenbenutzer gehört genau einer Firma. Gibt es schon Doppelzuordnungen, bleibt der Index aus und es gibt eine Warnung.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.company_members GROUP BY user_id HAVING count(*) > 1) THEN
    RAISE WARNING 'Es gibt Nutzer in mehreren Firmen. Bitte bereinigen und danach: CREATE UNIQUE INDEX company_members_one_company_per_user ON public.company_members (user_id);';
  ELSE
    CREATE UNIQUE INDEX company_members_one_company_per_user ON public.company_members (user_id);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Rechte-Funktionen
-- ---------------------------------------------------------------------------

-- true, solange der angemeldete Firmenbenutzer das Startpasswort noch nicht geändert hat.
CREATE FUNCTION public.password_change_pending() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.company_members m WHERE m.user_id = auth.uid() AND m.must_change_password);
$$;

-- Mitglied der Firma und Passwort schon geändert (die Funktion bleibt für bestehende Aufrufer erhalten).
CREATE OR REPLACE FUNCTION public.is_company_member(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.company_members m
    WHERE m.company_id = cid AND m.user_id = auth.uid() AND NOT m.must_change_password
  );
$$;

-- Hat der angemeldete Nutzer in dieser Firma das Recht? Die Rolle liefert die Rechte (role_permissions).
-- Eine gesperrte Firma darf nur noch ihren eigenen Firmensatz lesen (damit die App „gesperrt“ anzeigen kann).
CREATE FUNCTION public.has_company_permission(cid uuid, perm text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.company_members m
    JOIN public.role_permissions rp ON rp.role = m.role
    JOIN public.companies c ON c.id = m.company_id
    WHERE m.company_id = cid
      AND m.user_id = auth.uid()
      AND NOT m.must_change_password
      AND rp.permission = perm
      AND (c.status = 'active' OR perm = 'company.read')
  );
$$;

CREATE FUNCTION public.has_platform_permission(perm text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_operators o
    JOIN public.role_permissions rp ON rp.role = o.role
    WHERE o.user_id = auth.uid() AND rp.permission = perm
  ) AND NOT public.password_change_pending();
$$;

REVOKE ALL ON FUNCTION public.password_change_pending(), public.has_company_permission(uuid, text),
  public.has_platform_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.password_change_pending(), public.has_company_permission(uuid, text),
  public.has_platform_permission(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Policies: von „Mitglied“ auf „Recht der Rolle“ umgestellt
-- ---------------------------------------------------------------------------
DROP POLICY "companies_member_select" ON public.companies;
DROP POLICY "companies_member_update" ON public.companies;
DROP POLICY "companies_operator_select" ON public.companies;
DROP POLICY "company_members_member_select" ON public.company_members;
DROP POLICY "services_member_all" ON public.services;
DROP POLICY "customers_member_all" ON public.customers;
DROP POLICY "inquiry_photos_member_all" ON public.inquiry_photos;
DROP POLICY "appointments_member_all" ON public.appointments;
DROP POLICY "inquiries_member_select" ON public.inquiries;
DROP POLICY "inquiries_member_insert" ON public.inquiries;
DROP POLICY "inquiries_member_update" ON public.inquiries;
DROP POLICY "inquiries_member_delete" ON public.inquiries;
DROP POLICY "inquiry_events_member_select" ON public.inquiry_events;
DROP POLICY "inquiry_events_member_insert" ON public.inquiry_events;
DROP POLICY "email_outbox_member_select" ON public.email_outbox;
DROP POLICY "audit_log_member_select" ON public.audit_log;

-- Firma: Mitarbeiter der Firma lesen den eigenen Firmensatz; der Admin liest alle Firmensätze (nur diese Tabelle).
CREATE POLICY "companies_read" ON public.companies FOR SELECT TO authenticated
  USING (public.has_company_permission(id, 'company.read'));
CREATE POLICY "companies_update" ON public.companies FOR UPDATE TO authenticated
  USING (public.has_company_permission(id, 'settings.manage'))
  WITH CHECK (public.has_company_permission(id, 'settings.manage'));
CREATE POLICY "companies_admin_read" ON public.companies FOR SELECT TO authenticated
  USING (public.has_platform_permission('companies.read'));

-- Jeder sieht nur die eigene Zeile. Das gilt auch, solange das Startpasswort noch nicht geändert ist.
CREATE POLICY "company_members_self_select" ON public.company_members FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Leistungen
CREATE POLICY "services_select" ON public.services FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'settings.manage'));
CREATE POLICY "services_insert" ON public.services FOR INSERT TO authenticated
  WITH CHECK (public.has_company_permission(company_id, 'settings.manage'));
CREATE POLICY "services_update" ON public.services FOR UPDATE TO authenticated
  USING (public.has_company_permission(company_id, 'settings.manage'))
  WITH CHECK (public.has_company_permission(company_id, 'settings.manage'));
CREATE POLICY "services_delete" ON public.services FOR DELETE TO authenticated
  USING (public.has_company_permission(company_id, 'settings.manage'));

-- Kunden
CREATE POLICY "customers_select" ON public.customers FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'customers.read'));
CREATE POLICY "customers_insert" ON public.customers FOR INSERT TO authenticated
  WITH CHECK (public.has_company_permission(company_id, 'customers.write'));
CREATE POLICY "customers_update" ON public.customers FOR UPDATE TO authenticated
  USING (public.has_company_permission(company_id, 'customers.write'))
  WITH CHECK (public.has_company_permission(company_id, 'customers.write'));
CREATE POLICY "customers_delete" ON public.customers FOR DELETE TO authenticated
  USING (public.has_company_permission(company_id, 'customers.write'));

-- Anfragen/Aufträge: endgültig löschen nur, was bereits im Papierkorb liegt
CREATE POLICY "inquiries_select" ON public.inquiries FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'orders.read'));
CREATE POLICY "inquiries_insert" ON public.inquiries FOR INSERT TO authenticated
  WITH CHECK (public.has_company_permission(company_id, 'orders.write'));
CREATE POLICY "inquiries_update" ON public.inquiries FOR UPDATE TO authenticated
  USING (public.has_company_permission(company_id, 'orders.write'))
  WITH CHECK (public.has_company_permission(company_id, 'orders.write'));
CREATE POLICY "inquiries_delete" ON public.inquiries FOR DELETE TO authenticated
  USING (public.has_company_permission(company_id, 'orders.write') AND deleted_at IS NOT NULL);

CREATE POLICY "inquiry_photos_select" ON public.inquiry_photos FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'orders.read'));
CREATE POLICY "inquiry_photos_write" ON public.inquiry_photos FOR ALL TO authenticated
  USING (public.has_company_permission(company_id, 'orders.write'))
  WITH CHECK (public.has_company_permission(company_id, 'orders.write'));

CREATE POLICY "appointments_select" ON public.appointments FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'orders.read'));
CREATE POLICY "appointments_write" ON public.appointments FOR ALL TO authenticated
  USING (public.has_company_permission(company_id, 'orders.write'))
  WITH CHECK (public.has_company_permission(company_id, 'orders.write'));

-- Zeitleiste: nur lesen und anhängen
CREATE POLICY "inquiry_events_select" ON public.inquiry_events FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'orders.read'));
CREATE POLICY "inquiry_events_insert" ON public.inquiry_events FOR INSERT TO authenticated
  WITH CHECK (public.has_company_permission(company_id, 'orders.write'));

-- E-Mail-Ausgang und Protokoll: nur lesen; geschrieben wird mit der Service-Rolle
CREATE POLICY "email_outbox_select" ON public.email_outbox FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'messages.read'));
CREATE POLICY "audit_log_select" ON public.audit_log FOR SELECT TO authenticated
  USING (company_id IS NOT NULL AND public.has_company_permission(company_id, 'audit.read'));

-- Storage: Fotos der Anfragen
DROP POLICY "inquiry_photos_member_read" ON storage.objects;
CREATE POLICY "inquiry_photos_member_read" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'inquiry-photos'
    AND EXISTS (
      SELECT 1 FROM public.company_members m
      WHERE m.user_id = auth.uid()
        AND m.company_id::text = (storage.foldername(name))[1]
        AND public.has_company_permission(m.company_id, 'orders.read')
    )
  );

-- Kontaktdaten der Ansprechperson (optional). Beides darf die Firma selbst ändern, der Status nicht.
ALTER TABLE public.companies ADD COLUMN contact_person text CHECK (contact_person IS NULL OR char_length(contact_person) <= 120);
ALTER TABLE public.companies ADD COLUMN contact_phone text CHECK (contact_phone IS NULL OR char_length(contact_phone) <= 40);
GRANT UPDATE (contact_person, contact_phone) ON public.companies TO authenticated;
