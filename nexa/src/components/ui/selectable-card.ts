import { cva, type VariantProps } from "class-variance-authority";

/**
 * Keyboard focus for hand-built buttons: a solid 2px outline outside the element. An outline, not a ring, so it
 * never fights the inset ring a selected card uses (both are box-shadow).
 */
export const focusOutline =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * A card you pick (role="radio" or "checkbox"): score rows and answer options. The look follows aria-checked, so
 * the markup only has to say what is picked. The border never changes width (the selected edge is an inset ring),
 * so nothing inside moves when someone picks.
 */
export const selectableCard = cva(
  [
    "relative flex w-full gap-3 rounded-lg border-[1.5px] border-border bg-card text-left",
    "transition-[border-color,box-shadow,background-color,opacity,scale] duration-(--dur-fast) ease-(--ease-out-soft)",
    "hover:border-ring/50 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-60",
    "aria-checked:ring-1 aria-checked:ring-inset",
    focusOutline,
  ],
  {
    variants: {
      tone: {
        default: "aria-checked:border-primary aria-checked:ring-primary",
        danger: "aria-checked:border-destructive aria-checked:ring-destructive",
      },
      size: {
        /** One line of text: answer options. */
        md: "min-h-12 items-center px-3.5 py-2 text-sm",
        /** A name with room for a description: score rows. */
        lg: "items-start py-3 pr-3.5 pl-3",
      },
      /** Tint the picked card's background as well (answer options, where the indicator is small). */
      tint: { none: "", soft: "aria-checked:bg-accent" },
    },
    defaultVariants: { tone: "default", size: "md", tint: "none" },
  },
);

export type SelectableCardProps = VariantProps<typeof selectableCard>;
