-- GreenDesk: Arbeitsbereich der Firma. Kategorien, Kundenbilder, Mitarbeiter und Einsätze, Zahlungen,
-- Nachrichten an Kunden und Einstellungen. Jede Tabelle trägt company_id; die Policies fragen das Recht der Rolle.
-- Jede Beziehung zwischen zwei Tabellen läuft über (id, company_id), damit nie etwas einer fremden Firma verknüpft wird.

-- ---------------------------------------------------------------------------
-- Einstellungen der Firma (eine Zeile je Firma)
-- ---------------------------------------------------------------------------
CREATE TABLE public.company_settings (
  company_id uuid PRIMARY KEY REFERENCES public.companies (id) ON DELETE CASCADE,
  -- Kunden aus der App anschreiben: aus, bis die Firma es einschaltet
  messaging_enabled boolean NOT NULL DEFAULT false,
  -- Standardaufwand je Auftrag, wenn kein Aufwand geschätzt wurde
  avg_order_hours numeric(6, 1) NOT NULL DEFAULT 8 CHECK (avg_order_hours > 0 AND avg_order_hours <= 1000),
  -- Anteil der Kapazität, der als Puffer frei bleibt
  capacity_buffer_pct int NOT NULL DEFAULT 15 CHECK (capacity_buffer_pct BETWEEN 0 AND 50),
  -- Eigene Übersicht: Liste aus { id, visible } in der gewünschten Reihenfolge
  dashboard_widgets jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(dashboard_widgets) = 'array' AND jsonb_array_length(dashboard_widgets) <= 20),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION public.create_company_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.company_settings (company_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER companies_create_settings AFTER INSERT ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.create_company_settings();
INSERT INTO public.company_settings (company_id) SELECT id FROM public.companies ON CONFLICT DO NOTHING;
CREATE TRIGGER company_settings_touch BEFORE UPDATE ON public.company_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Kunden: Beschreibung der gewünschten Arbeit, Kategorien, Bilder
-- ---------------------------------------------------------------------------
ALTER TABLE public.customers
  ADD COLUMN work_description text CHECK (work_description IS NULL OR char_length(work_description) <= 5000);

CREATE TABLE public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  color text NOT NULL DEFAULT 'green' CHECK (color IN ('green', 'blue', 'amber', 'purple', 'red', 'gray')),
  sort int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, company_id)
);
CREATE UNIQUE INDEX categories_company_name_idx ON public.categories (company_id, lower(name));

CREATE TABLE public.customer_categories (
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  category_id uuid NOT NULL,
  PRIMARY KEY (customer_id, category_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES public.customers (id, company_id) ON DELETE CASCADE,
  FOREIGN KEY (category_id, company_id) REFERENCES public.categories (id, company_id) ON DELETE CASCADE
);
CREATE INDEX customer_categories_company_idx ON public.customer_categories (company_id, category_id);

-- Bilder dazu, wie der Auftrag aussehen soll. Datei im privaten Bucket „customer-images“,
-- Pfad: <company_id>/<customer_id>/<datei>.jpg. Hochgeladen wird nur mit der Service-Rolle.
CREATE TABLE public.customer_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  storage_path text NOT NULL,
  caption text CHECK (caption IS NULL OR char_length(caption) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (customer_id, company_id) REFERENCES public.customers (id, company_id) ON DELETE CASCADE
);
CREATE INDEX customer_images_customer_idx ON public.customer_images (customer_id);

INSERT INTO storage.buckets (id, name, public) VALUES ('customer-images', 'customer-images', false)
ON CONFLICT (id) DO NOTHING;
CREATE POLICY "customer_images_member_read" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'customer-images'
    AND EXISTS (
      SELECT 1 FROM public.company_members m
      WHERE m.user_id = auth.uid()
        AND m.company_id::text = (storage.foldername(name))[1]
        AND public.has_company_permission(m.company_id, 'customers.read')
    )
  );

-- ---------------------------------------------------------------------------
-- Aufträge: geschätzter Aufwand für die Kapazitätsplanung
-- ---------------------------------------------------------------------------
ALTER TABLE public.inquiries
  ADD COLUMN estimated_hours numeric(6, 1) CHECK (estimated_hours IS NULL OR (estimated_hours > 0 AND estimated_hours <= 1000));

-- ---------------------------------------------------------------------------
-- Mitarbeiter, Einsätze, Abwesenheiten
-- ---------------------------------------------------------------------------
CREATE TABLE public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  job_title text CHECK (job_title IS NULL OR char_length(job_title) <= 120),
  phone text CHECK (phone IS NULL OR char_length(phone) <= 40),
  weekly_hours numeric(4, 1) NOT NULL DEFAULT 40 CHECK (weekly_hours > 0 AND weekly_hours <= 80),
  -- Arbeitstage als ISO-Wochentage: 1 = Montag ... 7 = Sonntag
  work_days smallint[] NOT NULL DEFAULT '{1,2,3,4,5}'
    CHECK (cardinality(work_days) BETWEEN 1 AND 7 AND work_days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, company_id)
);
CREATE INDEX employees_company_idx ON public.employees (company_id, active);

CREATE TABLE public.employee_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  inquiry_id uuid,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  location text CHECK (location IS NULL OR char_length(location) <= 200),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  FOREIGN KEY (employee_id, company_id) REFERENCES public.employees (id, company_id) ON DELETE CASCADE,
  FOREIGN KEY (inquiry_id, company_id) REFERENCES public.inquiries (id, company_id) ON DELETE SET NULL (inquiry_id)
);
CREATE INDEX employee_assignments_company_idx ON public.employee_assignments (company_id, starts_at);
CREATE INDEX employee_assignments_employee_idx ON public.employee_assignments (employee_id, starts_at);

-- Abwesenheit in ganzen Tagen. Bewusst ohne Grund „krank“: Gesundheitsdaten werden nicht gespeichert.
CREATE TABLE public.employee_absences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  reason text NOT NULL DEFAULT 'unavailable' CHECK (reason IN ('vacation', 'training', 'unavailable', 'other')),
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on),
  FOREIGN KEY (employee_id, company_id) REFERENCES public.employees (id, company_id) ON DELETE CASCADE
);
CREATE INDEX employee_absences_company_idx ON public.employee_absences (company_id, starts_on);

-- ---------------------------------------------------------------------------
-- Zahlungen: Einnahmen und Ausgaben in Cent (EUR)
-- ---------------------------------------------------------------------------
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('income', 'expense')),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 100000000000),
  -- Datum der Rechnung oder Buchung
  occurred_on date NOT NULL,
  -- Fälligkeit, solange offen
  due_on date,
  -- gesetzt = bezahlt, leer = offen
  paid_on date,
  category text CHECK (category IS NULL OR char_length(category) <= 60),
  counterparty text CHECK (counterparty IS NULL OR char_length(counterparty) <= 120),
  description text CHECK (description IS NULL OR char_length(description) <= 500),
  customer_id uuid,
  inquiry_id uuid,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (customer_id, company_id) REFERENCES public.customers (id, company_id) ON DELETE SET NULL (customer_id),
  FOREIGN KEY (inquiry_id, company_id) REFERENCES public.inquiries (id, company_id) ON DELETE SET NULL (inquiry_id)
);
CREATE INDEX payments_company_date_idx ON public.payments (company_id, occurred_on DESC);
CREATE INDEX payments_company_open_idx ON public.payments (company_id) WHERE paid_on IS NULL;

-- ---------------------------------------------------------------------------
-- Nachrichten an Kunden aus der App (Verlauf; der Versand läuft über email_outbox)
-- ---------------------------------------------------------------------------
CREATE TABLE public.customer_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
  outbox_id uuid REFERENCES public.email_outbox (id) ON DELETE SET NULL,
  sent_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (customer_id, company_id) REFERENCES public.customers (id, company_id) ON DELETE CASCADE
);
CREATE INDEX customer_messages_customer_idx ON public.customer_messages (customer_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Zugriffsregeln
-- ---------------------------------------------------------------------------
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_absences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.company_settings, public.categories, public.customer_categories, public.customer_images,
  public.employees, public.employee_assignments, public.employee_absences, public.payments,
  public.customer_messages FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.company_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories, public.customer_categories, public.employees,
  public.employee_assignments, public.employee_absences, public.payments TO authenticated;
-- Bilder und Nachrichten schreibt nur der Server (Prüfung der Datei, Warteschlange); Nutzer dürfen sie lesen
-- und Bildunterschriften ändern oder Bilder entfernen.
GRANT SELECT, UPDATE, DELETE ON public.customer_images TO authenticated;
GRANT SELECT ON public.customer_messages TO authenticated;
GRANT ALL ON public.company_settings, public.categories, public.customer_categories, public.customer_images,
  public.employees, public.employee_assignments, public.employee_absences, public.payments,
  public.customer_messages TO service_role;

CREATE POLICY "company_settings_select" ON public.company_settings FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'company.read'));
CREATE POLICY "company_settings_update" ON public.company_settings FOR UPDATE TO authenticated
  USING (
    public.has_company_permission(company_id, 'settings.manage')
    OR public.has_company_permission(company_id, 'dashboard.customize')
  )
  WITH CHECK (
    public.has_company_permission(company_id, 'settings.manage')
    OR public.has_company_permission(company_id, 'dashboard.customize')
  );

CREATE POLICY "categories_select" ON public.categories FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'customers.read'));
CREATE POLICY "categories_write" ON public.categories FOR ALL TO authenticated
  USING (public.has_company_permission(company_id, 'categories.manage'))
  WITH CHECK (public.has_company_permission(company_id, 'categories.manage'));

CREATE POLICY "customer_categories_select" ON public.customer_categories FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'customers.read'));
CREATE POLICY "customer_categories_write" ON public.customer_categories FOR ALL TO authenticated
  USING (public.has_company_permission(company_id, 'customers.write'))
  WITH CHECK (public.has_company_permission(company_id, 'customers.write'));

CREATE POLICY "customer_images_select" ON public.customer_images FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'customers.read'));
CREATE POLICY "customer_images_update" ON public.customer_images FOR UPDATE TO authenticated
  USING (public.has_company_permission(company_id, 'customers.write'))
  WITH CHECK (public.has_company_permission(company_id, 'customers.write'));
CREATE POLICY "customer_images_delete" ON public.customer_images FOR DELETE TO authenticated
  USING (public.has_company_permission(company_id, 'customers.write'));

CREATE POLICY "employees_select" ON public.employees FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'employees.read'));
CREATE POLICY "employees_write" ON public.employees FOR ALL TO authenticated
  USING (public.has_company_permission(company_id, 'employees.write'))
  WITH CHECK (public.has_company_permission(company_id, 'employees.write'));

CREATE POLICY "employee_assignments_select" ON public.employee_assignments FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'employees.read'));
CREATE POLICY "employee_assignments_write" ON public.employee_assignments FOR ALL TO authenticated
  USING (public.has_company_permission(company_id, 'employees.write'))
  WITH CHECK (public.has_company_permission(company_id, 'employees.write'));

CREATE POLICY "employee_absences_select" ON public.employee_absences FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'employees.read'));
CREATE POLICY "employee_absences_write" ON public.employee_absences FOR ALL TO authenticated
  USING (public.has_company_permission(company_id, 'employees.write'))
  WITH CHECK (public.has_company_permission(company_id, 'employees.write'));

CREATE POLICY "payments_select" ON public.payments FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'finance.read'));
CREATE POLICY "payments_write" ON public.payments FOR ALL TO authenticated
  USING (public.has_company_permission(company_id, 'finance.write'))
  WITH CHECK (public.has_company_permission(company_id, 'finance.write'));

CREATE POLICY "customer_messages_select" ON public.customer_messages FOR SELECT TO authenticated
  USING (public.has_company_permission(company_id, 'messages.read'));
