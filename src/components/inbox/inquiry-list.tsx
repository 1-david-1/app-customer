import { Link } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { formatBerlinDate } from "@/lib/berlin-time";
import { isOverdue } from "@/lib/inbox";
import { STATUS_LABEL_DE } from "@/lib/inquiry-status";
import type { InquiryListItem } from "@/lib/inquiry-types";

/** Liste von Anfragen eines Fachs. Überfällige und mögliche Doppelte sind gekennzeichnet. */
export function InquiryList({ items, overdueHours, now }: { items: InquiryListItem[]; overdueHours: number; now: Date }) {
  if (items.length === 0) {
    return <p className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Hier ist nichts.</p>;
  }
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-card">
      {items.map((i) => {
        const overdue = isOverdue(i, now, overdueHours);
        return (
          <li key={i.id}>
            <Link
              to="/anfragen/$id"
              params={{ id: i.id }}
              className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3 hover:bg-accent/50"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {i.customer_name ?? "Unbekannt"}
                  {i.service_name ? <span className="font-normal text-muted-foreground"> · {i.service_name}</span> : null}
                </p>
                <p className="line-clamp-2 text-sm text-muted-foreground">{i.description}</p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {overdue && <Badge variant="destructive">Überfällig</Badge>}
                {i.duplicate_of && <Badge variant="outline">Mögliche Doppelte</Badge>}
                <Badge variant={i.status === "new" ? "default" : "secondary"}>{STATUS_LABEL_DE[i.status]}</Badge>
                <span>{i.reference}</span>
                <span>{formatBerlinDate(i.created_at)}</span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
