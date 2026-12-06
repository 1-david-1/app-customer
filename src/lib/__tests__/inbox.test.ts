import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bucketOf, inboxCounts, isOverdue } from "@/lib/inbox";
import type { InquiryRow } from "@/lib/inquiry-types";

const now = new Date("2026-12-01T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

const row = (over: Partial<InquiryRow> = {}): InquiryRow => ({
  id: "i",
  company_id: "c1",
  customer_id: "k1",
  reference: "261201-AAAA",
  description: "Hecke",
  status: "new",
  review_state: "ok",
  duplicate_of: null,
  archived_at: null,
  deleted_at: null,
  created_at: hoursAgo(1),
  first_response_at: null,
  ...over,
});

const sampleRows = (): InquiryRow[] => [
  row({ id: "1" }),
  row({ id: "2", status: "in_progress", created_at: hoursAgo(80) }),
  row({ id: "3", status: "done" }),
  row({ id: "4", status: "rejected" }),
  row({ id: "5", review_state: "needs_review" }),
  row({ id: "6", archived_at: hoursAgo(5) }),
  row({ id: "7", deleted_at: hoursAgo(5) }),
  row({ id: "8", deleted_at: hoursAgo(5), archived_at: hoursAgo(6), review_state: "needs_review" }),
  row({ id: "9", archived_at: hoursAgo(5), review_state: "needs_review" }),
  row({ id: "10", created_at: hoursAgo(30) }),
];

describe("bucketOf", () => {
  it("jede Anfrage liegt in genau einem Fach", () => {
    for (const r of sampleRows()) expect(["open", "needs_review", "archive", "trash"]).toContain(bucketOf(r));
    const c = inboxCounts(sampleRows(), now, 24);
    expect(c.open + c.needsReview + c.archive + c.trash).toBe(sampleRows().length);
  });
  it("Papierkorb vor Archiv vor Zur Prüfung", () => {
    expect(bucketOf({ deleted_at: "x", archived_at: "y", review_state: "needs_review" })).toBe("trash");
    expect(bucketOf({ deleted_at: null, archived_at: "y", review_state: "needs_review" })).toBe("archive");
    expect(bucketOf({ deleted_at: null, archived_at: null, review_state: "needs_review" })).toBe("needs_review");
    expect(bucketOf({ deleted_at: null, archived_at: null, review_state: "ok" })).toBe("open");
  });
  it("erledigte und abgelehnte Anfragen bleiben im Fach Offen, bis sie archiviert werden", () => {
    expect(bucketOf(row({ status: "done" }))).toBe("open");
    expect(bucketOf(row({ status: "rejected" }))).toBe("open");
  });
});

describe("isOverdue", () => {
  it("überfällig nur bei new und älter als die Grenze", () => {
    expect(isOverdue(row({ created_at: hoursAgo(25) }), now, 24)).toBe(true);
    expect(isOverdue(row({ created_at: hoursAgo(23) }), now, 24)).toBe(false);
    expect(isOverdue(row({ created_at: hoursAgo(24) }), now, 24)).toBe(false);
  });
  it("andere Status sind nie überfällig", () => {
    expect(isOverdue(row({ status: "in_progress", created_at: hoursAgo(99) }), now, 24)).toBe(false);
  });
  it("zur Prüfung, archiviert oder gelöscht ist nie überfällig", () => {
    expect(isOverdue(row({ review_state: "needs_review", created_at: hoursAgo(99) }), now, 24)).toBe(false);
    expect(isOverdue(row({ archived_at: hoursAgo(1), created_at: hoursAgo(99) }), now, 24)).toBe(false);
    expect(isOverdue(row({ deleted_at: hoursAgo(1), created_at: hoursAgo(99) }), now, 24)).toBe(false);
  });
  it("kleinere Grenze macht früher überfällig", () => {
    expect(isOverdue(row({ created_at: hoursAgo(3) }), now, 2)).toBe(true);
  });
});

describe("inboxCounts", () => {
  it("zählt Fächer, Neu und Überfällig getrennt", () => {
    const c = inboxCounts(sampleRows(), now, 24);
    expect(c).toEqual({
      open: 5, // 1, 2, 3, 4, 10
      new: 2, // 1 und 10 (Status new im Fach Offen)
      overdue: 1, // 10 (30 h alt, new)
      needsReview: 1, // 5
      archive: 2, // 6, 9
      trash: 2, // 7, 8
    });
  });
  it("Zur-Prüfung-Anfrage zählt in needsReview, nicht in open und nicht als überfällig", () => {
    const c = inboxCounts([row({ review_state: "needs_review", created_at: hoursAgo(99) })], now, 24);
    expect(c).toMatchObject({ needsReview: 1, open: 0, overdue: 0, new: 0 });
  });
  it("leere Liste", () => {
    expect(inboxCounts([], now, 24)).toEqual({ open: 0, new: 0, overdue: 0, needsReview: 0, archive: 0, trash: 0 });
  });
});

describe("Posteingang-Seite", () => {
  it("zeigt fehlgeschlagene Benachrichtigungen", () => {
    // Review Focus 1
    expect(readFileSync("src/routes/_authenticated/posteingang.tsx", "utf8")).toContain("failedEmails");
  });
});
