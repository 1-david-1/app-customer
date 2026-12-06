import type { InboxBucket, InquiryRow } from "@/lib/inquiry-types";

/** In welches Fach gehört die Anfrage? Reihenfolge: Papierkorb, Archiv, Zur Prüfung, sonst Offen. */
export function bucketOf(i: Pick<InquiryRow, "deleted_at" | "archived_at" | "review_state">): InboxBucket {
  if (i.deleted_at) return "trash";
  if (i.archived_at) return "archive";
  if (i.review_state === "needs_review") return "needs_review";
  return "open";
}

/** Überfällig: noch „Neu“, im Fach Offen und älter als die eingestellte Zeit. */
export function isOverdue(
  i: Pick<InquiryRow, "status" | "review_state" | "created_at" | "deleted_at" | "archived_at">,
  now: Date,
  overdueHours: number,
): boolean {
  if (bucketOf(i) !== "open" || i.status !== "new") return false;
  return now.getTime() - new Date(i.created_at).getTime() > overdueHours * 3_600_000;
}

export type InboxCounts = {
  open: number;
  new: number;
  overdue: number;
  needsReview: number;
  archive: number;
  trash: number;
};

export function inboxCounts(
  list: Pick<InquiryRow, "status" | "review_state" | "created_at" | "deleted_at" | "archived_at">[],
  now: Date,
  overdueHours: number,
): InboxCounts {
  const c: InboxCounts = { open: 0, new: 0, overdue: 0, needsReview: 0, archive: 0, trash: 0 };
  for (const i of list) {
    const bucket = bucketOf(i);
    if (bucket === "open") {
      c.open++;
      if (i.status === "new") c.new++;
      if (isOverdue(i, now, overdueHours)) c.overdue++;
    } else if (bucket === "needs_review") c.needsReview++;
    else if (bucket === "archive") c.archive++;
    else c.trash++;
  }
  return c;
}
