// Von Hand geschrieben nach supabase/migrations. Nach Änderungen an der Datenbank neu erzeugen:
//   npx supabase gen types typescript --project-id <PROJEKT-ID> > src/integrations/supabase/types.ts
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

/** Tabelle mit Pflichtfeldern beim Einfügen (Req) und nicht beschreibbaren, erzeugten Spalten (Gen). */
type T<R, Req extends keyof R, Gen extends keyof R = never> = {
  Row: R;
  Insert: Pick<R, Req> & Partial<Omit<R, Req | Gen>>;
  Update: Partial<Omit<R, Gen>>;
  Relationships: [];
};

type InquiryStatus = "new" | "in_progress" | "offer_sent" | "appointment_set" | "done" | "rejected";

export type Database = {
  public: {
    Tables: {
      companies: T<
        {
          id: string;
          name: string;
          slug: string;
          contact_email: string;
          privacy_url: string | null;
          imprint_url: string | null;
          overdue_hours: number;
          status: "active" | "suspended";
          contact_person: string | null;
          contact_phone: string | null;
          created_at: string;
        },
        "name" | "slug" | "contact_email"
      >;
      company_members: T<
        {
          company_id: string;
          user_id: string;
          role: "company_user";
          role_scope: string;
          must_change_password: boolean;
          created_at: string;
        },
        "company_id" | "user_id",
        "role_scope"
      >;
      platform_operators: T<
        { user_id: string; role: "platform_admin"; role_scope: string; created_at: string },
        "user_id",
        "role_scope"
      >;
      app_roles: T<{ key: string; scope: "platform" | "company"; label: string }, "key" | "scope" | "label">;
      role_permissions: T<{ role: string; permission: string }, "role" | "permission">;
      services: T<{ id: string; company_id: string; name: string; active: boolean; sort: number }, "company_id" | "name">;
      customers: T<
        {
          id: string;
          company_id: string;
          name: string;
          email: string;
          email_key: string;
          phone: string | null;
          work_description: string | null;
          created_at: string;
        },
        "company_id" | "name" | "email",
        "email_key"
      >;
      inquiries: T<
        {
          id: string;
          company_id: string;
          customer_id: string;
          reference: string;
          status: InquiryStatus;
          source: "form" | "manual";
          service_name: string | null;
          description: string;
          address_text: string | null;
          postal_code: string | null;
          preferred_period: string | null;
          review_state: "ok" | "needs_review";
          duplicate_of: string | null;
          archived_at: string | null;
          deleted_at: string | null;
          first_response_at: string | null;
          estimated_hours: number | null;
          created_at: string;
          updated_at: string;
        },
        "company_id" | "customer_id" | "reference" | "description"
      >;
      inquiry_photos: T<
        { id: string; company_id: string; inquiry_id: string; storage_path: string; created_at: string },
        "company_id" | "inquiry_id" | "storage_path"
      >;
      inquiry_events: T<
        {
          id: string;
          company_id: string;
          inquiry_id: string;
          type: string;
          payload: Json;
          actor_id: string | null;
          created_at: string;
        },
        "company_id" | "inquiry_id" | "type"
      >;
      appointments: T<
        {
          id: string;
          company_id: string;
          inquiry_id: string;
          starts_at: string;
          ends_at: string;
          note: string | null;
          created_at: string;
        },
        "company_id" | "inquiry_id" | "starts_at" | "ends_at"
      >;
      email_outbox: T<
        {
          id: string;
          company_id: string;
          inquiry_id: string | null;
          to_email: string;
          subject: string;
          html: string;
          reply_to: string | null;
          status: "pending" | "sent" | "failed";
          attempts: number;
          last_error: string | null;
          next_attempt_at: string;
          created_at: string;
          sent_at: string | null;
        },
        "company_id" | "to_email" | "subject" | "html"
      >;
      audit_log: T<
        {
          id: string;
          company_id: string | null;
          actor_id: string | null;
          action: string;
          target: string | null;
          created_at: string;
        },
        "action"
      >;
      company_settings: T<
        {
          company_id: string;
          messaging_enabled: boolean;
          avg_order_hours: number;
          capacity_buffer_pct: number;
          dashboard_widgets: Json;
          updated_at: string;
        },
        "company_id"
      >;
      categories: T<
        { id: string; company_id: string; name: string; color: string; sort: number; created_at: string },
        "company_id" | "name"
      >;
      customer_categories: T<{ company_id: string; customer_id: string; category_id: string }, "company_id" | "customer_id" | "category_id">;
      customer_images: T<
        {
          id: string;
          company_id: string;
          customer_id: string;
          storage_path: string;
          caption: string | null;
          created_at: string;
        },
        "company_id" | "customer_id" | "storage_path"
      >;
      employees: T<
        {
          id: string;
          company_id: string;
          name: string;
          job_title: string | null;
          phone: string | null;
          weekly_hours: number;
          work_days: number[];
          active: boolean;
          created_at: string;
        },
        "company_id" | "name"
      >;
      employee_assignments: T<
        {
          id: string;
          company_id: string;
          employee_id: string;
          inquiry_id: string | null;
          title: string;
          location: string | null;
          starts_at: string;
          ends_at: string;
          note: string | null;
          created_at: string;
        },
        "company_id" | "employee_id" | "title" | "starts_at" | "ends_at"
      >;
      employee_absences: T<
        {
          id: string;
          company_id: string;
          employee_id: string;
          starts_on: string;
          ends_on: string;
          reason: "vacation" | "training" | "unavailable" | "other";
          note: string | null;
          created_at: string;
        },
        "company_id" | "employee_id" | "starts_on" | "ends_on"
      >;
      payments: T<
        {
          id: string;
          company_id: string;
          direction: "income" | "expense";
          amount_cents: number;
          occurred_on: string;
          due_on: string | null;
          paid_on: string | null;
          category: string | null;
          counterparty: string | null;
          description: string | null;
          customer_id: string | null;
          inquiry_id: string | null;
          created_by: string | null;
          created_at: string;
        },
        "company_id" | "direction" | "amount_cents" | "occurred_on"
      >;
      customer_messages: T<
        {
          id: string;
          company_id: string;
          customer_id: string;
          subject: string;
          body: string;
          outbox_id: string | null;
          sent_by: string | null;
          created_at: string;
        },
        "company_id" | "customer_id" | "subject" | "body"
      >;
    };
    Views: { [_ in never]: never };
    Functions: {
      check_rate_limit: { Args: { _bucket: string; _max: number; _window_seconds: number }; Returns: boolean };
      is_company_member: { Args: { cid: string }; Returns: boolean };
      is_platform_operator: { Args: { [_ in never]: never }; Returns: boolean };
      has_company_permission: { Args: { cid: string; perm: string }; Returns: boolean };
      has_platform_permission: { Args: { perm: string }; Returns: boolean };
      password_change_pending: { Args: { [_ in never]: never }; Returns: boolean };
      purge_expired_trash: { Args: { [_ in never]: never }; Returns: number };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
