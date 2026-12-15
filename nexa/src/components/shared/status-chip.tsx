import { CircleAlert, CircleCheck, CircleMinus, CircleX, Clock } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One status chip for the whole app. Replaces the ~10 per-module copies of the
 * `rounded-full … + dot` markup. Semantic tone is separate from the accent hue.
 *
 * Status is never colour alone (GV One rule): every tone draws an icon beside the word, one icon per tone
 * (approved mock-status-chip-v1, 15 Dec 2026). The icon is hidden from screen readers because the word is right next to it.
 */
export type StatusTone = "success" | "warning" | "danger" | "info" | "primary" | "neutral";

const TONE: Record<StatusTone, string> = {
  success: "border-success/25 bg-success-muted text-success",
  warning: "border-warning/25 bg-warning/10 text-warning",
  danger: "border-destructive/25 bg-destructive-muted text-destructive",
  info: "border-accent-foreground/20 bg-accent text-accent-foreground",
  primary: "border-accent-foreground/20 bg-accent text-accent-foreground",
  neutral: "border-border bg-surface-muted text-muted-foreground",
};

/** Exported for the few chips that sit on a dark surface and draw their own colours (the clock card). */
export const TONE_ICON: Record<StatusTone, LucideIcon> = {
  success: CircleCheck,
  warning: Clock,
  danger: CircleX,
  info: CircleAlert,
  primary: CircleAlert,
  neutral: CircleMinus,
};

export function StatusChip({
  tone = "neutral",
  label,
  dot = true,
  icon,
  className,
}: {
  tone?: StatusTone;
  label: React.ReactNode;
  /** false for a label that is a category (a rater type), not a state, so it carries no mark. */
  dot?: boolean;
  /** Replaces the tone's icon, e.g. a triangle for "check this" instead of the clock for "waiting". */
  icon?: LucideIcon;
  className?: string;
}) {
  const Icon = icon ?? TONE_ICON[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONE[tone],
        className,
      )}
    >
      {dot && <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
      {label}
    </span>
  );
}
