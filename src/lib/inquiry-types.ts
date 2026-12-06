import type { ReviewState } from "@/lib/inquiry-intake";

export type { ReviewState };

export const INQUIRY_STATUSES = ["new", "in_progress", "offer_sent", "appointment_set", "done", "rejected"] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

/** Die vier Fächer des Posteingangs. Jede Anfrage liegt in genau einem. */
export type InboxBucket = "open" | "needs_review" | "archive" | "trash";
export const INBOX_BUCKETS: readonly InboxBucket[] = ["open", "needs_review", "archive", "trash"];

export interface InquiryRow {
  id: string;
  company_id: string;
  customer_id: string;
  reference: string;
  description: string;
  status: InquiryStatus;
  review_state: ReviewState;
  duplicate_of: string | null;
  archived_at: string | null;
  deleted_at: string | null;
  created_at: string;
  first_response_at: string | null;
}

/** Eine Zeile der Posteingangsliste: Anfrage mit den wichtigsten Kundendaten. */
export type InquiryListItem = Pick<
  InquiryRow,
  "id" | "reference" | "description" | "status" | "review_state" | "duplicate_of" | "archived_at" | "deleted_at" | "created_at" | "first_response_at"
> & {
  service_name: string | null;
  customer_name: string | null;
  customer_email: string | null;
};
