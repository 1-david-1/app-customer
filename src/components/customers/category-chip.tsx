import { CATEGORY_COLOR_CLASS, type CategoryColor } from "@/lib/categories";
import { cn } from "@/lib/utils";

/** Kleine farbige Marke für eine Kategorie. Der Name steht immer im Text (Farbe allein trägt keine Bedeutung). */
export function CategoryChip({ name, color, className }: { name: string; color: CategoryColor; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium", CATEGORY_COLOR_CLASS[color], className)}>
      {name}
    </span>
  );
}
