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
          created_at: string;
        },
        "name" | "slug" | "contact_email"
      >;
      company_members: T<{ company_id: string; user_id: string; role: "admin"; created_at: string }, "company_id" | "user_id">;
      platform_operators: T<{ user_id: string; created_at: string }, "user_id">;
      services: T<{ id: string; company_id: string; name: string; active: boolean; sort: number }, "company_id" | "name">;
      customers: T<
        {
          id: string;
          company_id: string;
          name: string;
          email: string;
          email_key: string;
          phone: string | null;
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
    };
    Views: { [_ in never]: never };
    Functions: {
      check_rate_limit: { Args: { _bucket: string; _max: number; _window_seconds: number }; Returns: boolean };
      is_company_member: { Args: { cid: string }; Returns: boolean };
      is_platform_operator: { Args: { [_ in never]: never }; Returns: boolean };
      purge_expired_trash: { Args: { [_ in never]: never }; Returns: number };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
