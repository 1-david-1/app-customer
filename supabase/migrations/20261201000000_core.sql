-- GreenDesk: Kern-Tabellen (Firmen, Zugänge, Kunden, Anfragen, Termine, E-Mail-Ausgang, Protokoll)
-- Jede fachliche Tabelle trägt company_id. Die Zugriffsregeln stehen in 20261201000100_rls.sql.

CREATE TABLE public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  contact_email text NOT NULL,
  privacy_url text,
  imprint_url text,
  overdue_hours int NOT NULL DEFAULT 24 CHECK (overdue_hours BETWEEN 1 AND 168),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.company_members (
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, user_id)
);
CREATE INDEX company_members_user_idx ON public.company_members (user_id);

CREATE TABLE public.platform_operators (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  active boolean NOT NULL DEFAULT true,
  sort int NOT NULL DEFAULT 0
);
CREATE INDEX services_company_idx ON public.services (company_id, sort);

CREATE TABLE public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  email text NOT NULL CHECK (char_length(email) <= 254),
  email_key text GENERATED ALWAYS AS (lower(email)) STORED,
  phone text CHECK (phone IS NULL OR char_length(phone) <= 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, email_key),
  UNIQUE (id, company_id)
);

CREATE TABLE public.inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  reference text NOT NULL,
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'in_progress', 'offer_sent', 'appointment_set', 'done', 'rejected')),
  source text NOT NULL DEFAULT 'form' CHECK (source IN ('form', 'manual')),
  service_name text,
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 5000),
  address_text text,
  postal_code text,
  preferred_period text,
  review_state text NOT NULL DEFAULT 'ok' CHECK (review_state IN ('ok', 'needs_review')),
  duplicate_of uuid REFERENCES public.inquiries (id) ON DELETE SET NULL,
  archived_at timestamptz,
  deleted_at timestamptz,
  first_response_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, reference),
  UNIQUE (id, company_id),
  -- Kunde und Anfrage müssen zur selben Firma gehören
  FOREIGN KEY (customer_id, company_id) REFERENCES public.customers (id, company_id) ON DELETE RESTRICT
);
CREATE INDEX inquiries_company_created_idx ON public.inquiries (company_id, created_at DESC);
CREATE INDEX inquiries_company_status_idx ON public.inquiries (company_id, status);
CREATE INDEX inquiries_customer_idx ON public.inquiries (customer_id);

CREATE FUNCTION public.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER inquiries_touch BEFORE UPDATE ON public.inquiries
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.inquiry_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  inquiry_id uuid NOT NULL,
  storage_path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (inquiry_id, company_id) REFERENCES public.inquiries (id, company_id) ON DELETE CASCADE
);
CREATE INDEX inquiry_photos_inquiry_idx ON public.inquiry_photos (inquiry_id);

CREATE TABLE public.inquiry_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  inquiry_id uuid NOT NULL,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (inquiry_id, company_id) REFERENCES public.inquiries (id, company_id) ON DELETE CASCADE
);
CREATE INDEX inquiry_events_inquiry_idx ON public.inquiry_events (inquiry_id, created_at);

CREATE TABLE public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  inquiry_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  FOREIGN KEY (inquiry_id, company_id) REFERENCES public.inquiries (id, company_id) ON DELETE CASCADE
);
CREATE INDEX appointments_company_start_idx ON public.appointments (company_id, starts_at);

CREATE TABLE public.email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies (id) ON DELETE CASCADE,
  inquiry_id uuid REFERENCES public.inquiries (id) ON DELETE SET NULL,
  to_email text NOT NULL,
  subject text NOT NULL,
  html text NOT NULL,
  reply_to text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX email_outbox_due_idx ON public.email_outbox (status, next_attempt_at);

CREATE TABLE public.audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies (id) ON DELETE SET NULL,
  actor_id uuid,
  action text NOT NULL,
  target text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_company_idx ON public.audit_log (company_id, created_at DESC);
