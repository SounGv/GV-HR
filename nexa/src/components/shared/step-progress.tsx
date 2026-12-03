import { cn } from "@/lib/utils";

/**
 * One segment per step: done = filled, not yet = outlined, the open step = taller and darker. Shape tells them
 * apart as well as colour, and every segment keeps 3:1 against the card in both themes.
 */
export function StepProgress({
  done,
  current,
  label,
  unit = "",
  className,
}: {
  /** One entry per step, true when that step is finished. */
  done: boolean[];
  /** The step on screen now, or null when no single step is open (intro, review). */
  current: number | null;
  /** What is being counted, read out with the numbers, e.g. "ตอบแล้ว". */
  label: string;
  /** What one step is called, read after the total, e.g. "ข้อ". */
  unit?: string;
  className?: string;
}) {
  const finished = done.filter(Boolean).length;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={done.length}
      aria-valuenow={finished}
      aria-valuetext={`${label} ${finished} จาก ${done.length}${unit ? ` ${unit}` : ""}`}
      className={cn("flex h-2.5 items-center gap-1", className)}
    >
      {done.map((d, i) => (
        <span
          key={i}
          className={cn(
            "flex-1 rounded-full transition-[background-color,border-color,height] duration-(--dur-fast)",
            i === current
              ? "bg-accent-foreground h-2.5"
              : d
                ? "bg-primary h-1.5"
                : "border-border-interactive h-1.5 border",
          )}
        />
      ))}
    </div>
  );
}
