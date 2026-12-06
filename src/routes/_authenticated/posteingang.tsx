import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { InquiryList } from "@/components/inbox/inquiry-list";
import { getInboxCounts, listInquiries } from "@/lib/inquiries.functions";
import { INBOX_BUCKETS, type InboxBucket } from "@/lib/inquiry-types";

type Search = { bucket: InboxBucket };

export const Route = createFileRoute("/_authenticated/posteingang")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    bucket: INBOX_BUCKETS.includes(s.bucket as InboxBucket) ? (s.bucket as InboxBucket) : "open",
  }),
  component: Posteingang,
});

const TABS: { bucket: InboxBucket; label: string }[] = [
  { bucket: "open", label: "Offen" },
  { bucket: "needs_review", label: "Zur Prüfung" },
  { bucket: "archive", label: "Archiv" },
  { bucket: "trash", label: "Papierkorb" },
];

function Posteingang() {
  const { bucket } = Route.useSearch();
  const [showFinished, setShowFinished] = useState(false);
  const counts = useQuery({ queryKey: ["inbox-counts"], queryFn: () => getInboxCounts(), refetchInterval: 60_000 });
  const list = useQuery({ queryKey: ["inquiries", bucket], queryFn: () => listInquiries({ data: { bucket } }) });

  const countFor = (b: InboxBucket) =>
    counts.data ? { open: counts.data.new, needs_review: counts.data.needsReview, archive: counts.data.archive, trash: counts.data.trash }[b] : null;

  const items = (list.data?.items ?? []).filter(
    (i) => bucket !== "open" || showFinished || (i.status !== "done" && i.status !== "rejected"),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold text-foreground">Posteingang</h1>
        <div className="flex items-center gap-4">
          {counts.data && counts.data.overdue > 0 && (
            <p className="text-sm text-destructive">{counts.data.overdue} überfällig</p>
          )}
          <Link to="/anfragen/neu" className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:opacity-90">
            Anfrage erfassen
          </Link>
        </div>
      </div>

      {counts.data && counts.data.failedEmails > 0 && (
        <p role="alert" className="rounded-md border border-amber-500/50 bg-amber-50 p-3 text-sm text-amber-900">
          Bei {counts.data.failedEmails} E-Mail(s) ist der Versand fehlgeschlagen. Die Anfragen sind trotzdem gespeichert und hier
          sichtbar. Bitte prüfe die E-Mail-Einstellungen des Servers.
        </p>
      )}

      <nav aria-label="Fächer" className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((t) => {
          const n = countFor(t.bucket);
          const active = t.bucket === bucket;
          return (
            <Link
              key={t.bucket}
              to="/posteingang"
              search={{ bucket: t.bucket }}
              aria-current={active ? "page" : undefined}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${active ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              {t.label}
              {n !== null && n > 0 && <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">{n}</span>}
            </Link>
          );
        })}
      </nav>

      {bucket === "open" && (
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={showFinished} onChange={(e) => setShowFinished(e.target.checked)} />
          Erledigte und abgelehnte anzeigen
        </label>
      )}
      {bucket === "needs_review" && (
        <p className="text-sm text-muted-foreground">
          Diese Anfragen wurden automatisch zur Prüfung markiert, sind aber gespeichert. Echte Anfragen kannst du hier bearbeiten.
        </p>
      )}
      {bucket === "trash" && (
        <p className="text-sm text-muted-foreground">Der Papierkorb wird nach 30 Tagen automatisch geleert.</p>
      )}

      {list.isPending ? (
        <p className="text-sm text-muted-foreground">Wird geladen …</p>
      ) : list.isError ? (
        <p role="alert" className="text-sm text-destructive">Die Anfragen konnten nicht geladen werden. Bitte lade die Seite neu.</p>
      ) : (
        <InquiryList items={items} overdueHours={list.data.overdueHours} now={new Date()} />
      )}
    </div>
  );
}
