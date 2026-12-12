"use client";

import { cn } from "@/lib/utils";
import type { QuickFilterGroup, QuickFilterSelection } from "./quick-filters";

const chip =
  "inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-9 md:px-3";

/** One chip: pressed = filled with the primary colour, the word stays the same (state is not colour alone: aria-pressed and the fill). */
export function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        chip,
        pressed ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

/** Chips above a report table. Each group is one row; choosing the same chip again goes back to "ทั้งหมด". */
export function QuickFilterBar({
  groups,
  selection,
  onChange,
  shown,
  total,
}: {
  groups: QuickFilterGroup[];
  selection: QuickFilterSelection;
  onChange: (groupId: string, key: string | undefined) => void;
  shown: number;
  total: number;
}) {
  return (
    <div className="space-y-2 print:hidden">
      {groups.map((g) => (
        <div key={g.id} role="group" aria-label={g.label} className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">{g.label}</span>
          <Chip pressed={selection[g.id] === undefined} onClick={() => onChange(g.id, undefined)}>
            ทั้งหมด
          </Chip>
          {g.options.map((o) => (
            <Chip key={o.key} pressed={selection[g.id] === o.key} onClick={() => onChange(g.id, selection[g.id] === o.key ? undefined : o.key)}>
              {o.label}
            </Chip>
          ))}
        </div>
      ))}
      <p role="status" className="text-sm text-muted-foreground tabular-nums">
        แสดง {shown.toLocaleString("th-TH")} จาก {total.toLocaleString("th-TH")} รายการ
      </p>
    </div>
  );
}
