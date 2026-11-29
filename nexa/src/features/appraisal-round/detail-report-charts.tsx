"use client";

import { useEffect, useRef, useState } from "react";

/**
 * What the SVG charts of the detailed evaluation report share: a box that measures itself so a chart draws at its own width (labels
 * stay 12px or more, with a narrower layout on a phone instead of a sideways scroll), and the rounded-top column path.
 */

/**
 * Gives its children the width of the box they are in (520 until measured, so the first paint matches the server).
 * `plain` leaves the role and label to the chart inside (one that has buttons in it carries its own); `min` is the narrowest it draws.
 */
export function Measured({ label, children, plain = false, min = 280 }: { label: string; children: (width: number) => React.ReactNode; plain?: boolean; min?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(520);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setW(Math.max(min, Math.round(el.getBoundingClientRect().width)));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return (
    <div ref={ref} {...(plain ? {} : { role: "img", "aria-label": label })} className="w-full">
      {children(w)}
    </div>
  );
}

/** The top of a column is rounded, the foot is square on the baseline. */
export function columnPath(x: number, y: number, w: number, bottom: number, r = 4): string {
  const rr = Math.max(0, Math.min(r, w / 2, bottom - y));
  return `M${x},${bottom} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${bottom} Z`;
}
