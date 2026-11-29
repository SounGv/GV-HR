"use client";

import { useEffect, useRef, useState } from "react";

import { bandOf } from "./exec-summary-rules";

/**
 * The four charts of the executive overview in the detailed evaluation report: plain SVG in one blue family plus greys, with the
 * numbers written on the chart so nothing has to be read off an axis or a legend. Each chart measures the box it sits in and draws
 * itself at that width (labels stay 12px or more), with a narrower layout on a phone instead of a sideways scroll.
 */

const AXIS = "#e4e7ec";
const NARROW = 460;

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

const BAND_FILL = { good: "var(--status-normal-dot)", ok: "var(--status-late-dot)", watch: "var(--status-absent-dot)" } as const;

/**
 * Columns: how many people in each score range, 24px thick, coloured by the same three groups as everywhere else (ดี 90+, ปกติ 80-89,
 * ควรดู below 80). A count is printed only on the groups to look at and on the tallest one; the axis and the table under the chart carry the rest.
 */
export function DistributionChart({ bands }: { bands: { label: string; count: number; from: number }[] }) {
  return (
    <Measured label="กราฟแท่งการกระจายคะแนน">
      {(W) => {
        const narrow = W < NARROW;
        const H = 220;
        const L = 28;
        const Bm = 36;
        const Tp = 24;
        const peak = Math.max(0, ...bands.map((b) => b.count));
        const max = Math.max(4, Math.ceil(peak / 4) * 4);
        const slot = (W - L - 6) / bands.length;
        const bw = 24;
        const y = (v: number) => Tp + (H - Bm - Tp) * (1 - v / max);
        const grid: number[] = [];
        for (let g = 0; g <= max; g += max > 8 ? 4 : 2) grid.push(g);
        return (
          <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full">
            {grid.map((g) => (
              <g key={g}>
                <line x1={L} x2={W - 4} y1={y(g)} y2={y(g)} stroke={AXIS} />
                <text x={L - 6} y={y(g) + 4} textAnchor="end" fontSize="12" className="fill-muted-foreground">
                  {g}
                </text>
              </g>
            ))}
            {bands.map((b) => {
              const cx = L + slot * bands.indexOf(b) + slot / 2;
              const tone = bandOf(b.from);
              const showCount = b.count > 0 && (tone === "watch" || b.count === peak);
              return (
                <g key={b.label}>
                  <title>{`${b.label}: ${b.count} คน`}</title>
                  <rect x={cx - slot / 2} y={Tp} width={slot} height={H - Bm - Tp} fill="transparent" />
                  {b.count > 0 && <path d={columnPath(cx - bw / 2, y(b.count), bw, y(0), 4)} fill={BAND_FILL[tone]} />}
                  {showCount && (
                    <text x={cx} y={y(b.count) - 6} textAnchor="middle" fontSize="14" fontWeight="700" className="fill-foreground">
                      {b.count}
                    </text>
                  )}
                  <text x={cx} y={H - 14} textAnchor="middle" fontSize="12" className="fill-muted-foreground">
                    {narrow ? b.label.replace("ต่ำกว่า ", "<") : b.label}
                  </text>
                </g>
              );
            })}
          </svg>
        );
      }}
    </Measured>
  );
}
