-- GreenDesk: Zugriffsregeln. Die Trennung der Firmen wird hier in der Datenbank erzwungen.

CREATE FUNCTION public.is_company_member(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.company_members m WHERE m.company_id = cid AND m.user_id = auth.uid()
  );
$$;

CREATE FUNCTION public.is_platform_operator() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.platform_operators o WHERE o.user_id = auth.uid());
$$;

REVOKE ALL ON FUNCTION public.is_company_member(uuid), public.is_platform_operator() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_company_member(uuid), public.is_platform_operator() TO authenticated, service_role;

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inquiry_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inquiry_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- Tabellenrechte: anon bekommt nichts (das Formular läuft über eine Server-Funktion mit Service-Rolle).
REVOKE ALL ON public.companies, public.company_members, public.platform_operators, public.services,
  public.customers, public.inquiries, public.inquiry_photos, public.inquiry_events,
  public.appointments, public.email_outbox, public.audit_log FROM anon, authenticated;

GRANT SELECT ON public.companies, public.company_members, public.platform_operators,
  public.email_outbox, public.audit_log TO authenticated;
-- Firmen-Admins dürfen nur diese Spalten ihrer Firma ändern, nicht den Status.
GRANT UPDATE (name, contact_email, privacy_url, imprint_url, overdue_hours) ON public.companies TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.services, public.customers, public.inquiries,
  public.inquiry_photos, public.appointments TO authenticated;
GRANT SELECT, INSERT ON public.inquiry_events TO authenticated;
GRANT ALL ON public.companies, public.company_members, public.platform_operators, public.services,
  public.customers, public.inquiries, public.inquiry_photos, public.inquiry_events,
  public.appointments, public.email_outbox, public.audit_log TO service_role;

-- companies
CREATE POLICY "companies_member_select" ON public.companies FOR SELECT TO authenticated
  USING (public.is_company_member(id));
CREATE POLICY "companies_member_update" ON public.companies FOR UPDATE TO authenticated
  USING (public.is_company_member(id)) WITH CHECK (public.is_company_member(id));
CREATE POLICY "companies_operator_select" ON public.companies FOR SELECT TO authenticated
  USING (public.is_platform_operator());

-- Zugänge
CREATE POLICY "company_members_member_select" ON public.company_members FOR SELECT TO authenticated
  USING (public.is_company_member(company_id));
CREATE POLICY "platform_operators_self_select" ON public.platform_operators FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Leistungen, Kunden, Fotos, Termine: Mitglieder lesen und schreiben alles ihrer Firma
CREATE POLICY "services_member_all" ON public.services FOR ALL TO authenticated
  USING (public.is_company_member(company_id)) WITH CHECK (public.is_company_member(company_id));
CREATE POLICY "customers_member_all" ON public.customers FOR ALL TO authenticated
  USING (public.is_company_member(company_id)) WITH CHECK (public.is_company_member(company_id));
CREATE POLICY "inquiry_photos_member_all" ON public.inquiry_photos FOR ALL TO authenticated
  USING (public.is_company_member(company_id)) WITH CHECK (public.is_company_member(company_id));
CREATE POLICY "appointments_member_all" ON public.appointments FOR ALL TO authenticated
  USING (public.is_company_member(company_id)) WITH CHECK (public.is_company_member(company_id));

-- Anfragen: endgültig löschen nur, was bereits im Papierkorb liegt
CREATE POLICY "inquiries_member_select" ON public.inquiries FOR SELECT TO authenticated
  USING (public.is_company_member(company_id));
CREATE POLICY "inquiries_member_insert" ON public.inquiries FOR INSERT TO authenticated
  WITH CHECK (public.is_company_member(company_id));
CREATE POLICY "inquiries_member_update" ON public.inquiries FOR UPDATE TO authenticated
  USING (public.is_company_member(company_id)) WITH CHECK (public.is_company_member(company_id));
CREATE POLICY "inquiries_member_delete" ON public.inquiries FOR DELETE TO authenticated
  USING (public.is_company_member(company_id) AND deleted_at IS NOT NULL);

-- Zeitleiste: nur lesen und anhängen
CREATE POLICY "inquiry_events_member_select" ON public.inquiry_events FOR SELECT TO authenticated
  USING (public.is_company_member(company_id));
CREATE POLICY "inquiry_events_member_insert" ON public.inquiry_events FOR INSERT TO authenticated
  WITH CHECK (public.is_company_member(company_id));

-- E-Mail-Ausgang und Protokoll: Mitglieder dürfen nur lesen, geschrieben wird mit der Service-Rolle
CREATE POLICY "email_outbox_member_select" ON public.email_outbox FOR SELECT TO authenticated
  USING (public.is_company_member(company_id));
CREATE POLICY "audit_log_member_select" ON public.audit_log FOR SELECT TO authenticated
  USING (company_id IS NOT NULL AND public.is_company_member(company_id));
