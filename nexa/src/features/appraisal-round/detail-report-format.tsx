import { ArrowDown, ArrowUp, Minus } from "lucide-react";

import { cn } from "@/lib/utils";

export const fmt = (n: number | null | undefined) => (n === null || n === undefined ? "-" : Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Up or down arrow with the size of the change in percentage points; "เท่าเดิม" when nothing moved, "-" when there is nothing to compare. */
export function Delta({ value, className }: { value: number | null; className?: string }) {
  if (value === null) return <span className={cn("text-muted-foreground", className)}>-</span>;
  if (value === 0)
    return (
      <span className={cn("inline-flex items-center gap-1 text-muted-foreground", className)}>
        <Minus className="size-3.5" aria-hidden="true" />
        เท่าเดิม
      </span>
    );
  const up = value > 0;
  return (
    <span className={cn("inline-flex items-center gap-1 tabular-nums", up ? "text-success" : "text-destructive", className)}>
      {up ? <ArrowUp className="size-3.5" aria-hidden="true" /> : <ArrowDown className="size-3.5" aria-hidden="true" />}
      {up ? "ขึ้น" : "ลง"} {fmt(Math.abs(value))} จุด
    </span>
  );
}
