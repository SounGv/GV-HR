"use client";

import type { KeyboardEvent } from "react";

import { cn } from "@/lib/utils";

import { columnPath, Measured } from "./detail-report-charts";
import { bandOf, type BandTone } from "./exec-summary-rules";

/**
 * Small SVG charts of the executive summary (appraisal-boss-overview-mock.html, mock-appraisal-compare.html): vertical columns, a
 * smooth line and a sparkline measure the box they sit in and draw at that width (text stays 12px or more, nothing scrolls sideways
 * on a phone); the paired columns still draw at a fixed width in a box that scrolls. Columns are 24px, lines 2px, the latest round
 * is the only one printed and coloured. Every column, point or group that opens something is a real button for the keyboard.
 */

/** Card heading and the line under it across the report: the 20px section step on desktop (18px on a phone) and a 14px note. */
export const CARD_TITLE = "text-lg leading-snug font-semibold md:text-xl";
export const CARD_NOTE = "text-sm text-muted-foreground";

const TONE_FILL: Record<BandTone, string> = { good: "var(--band-good-dot)", ok: "var(--band-ok-dot)", watch: "var(--band-watch-dot)" };
export const toneFill = (percent: number): string => TONE_FILL[bandOf(percent)];

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const TEXT = "var(--foreground)";
const MUTED = "var(--muted-foreground)";
const GRID = "var(--chart-grid)";
const EDGE = "var(--border)";
const BLUE = "var(--chart-1)";

const hit = "cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";
function press(fn?: () => void) {
  return fn
    ? { role: "button" as const, tabIndex: 0, onClick: fn, onKeyDown: (e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), fn()) }
    : {};
}

/** The earlier rounds are a quiet grey; only the latest takes the accent (emphasis, not a colour per bar). */
const PREV = "var(--muted-foreground)";
const BAND_WORD: Record<BandTone, string> = { good: "ดี", ok: "ปกติ", watch: "ควรดู" };

/** "พ.ย. 69" -> "พ.ย." over "69" when the slot is too narrow for one line. */
function splitLabel(l: string, narrow: boolean): string[] {
  const i = l.lastIndexOf(" ");
  return narrow && i > 0 ? [l.slice(0, i), l.slice(i + 1)] : [l];
}

/**
 * Marks and words at 80 and 90, so the zones never rely on colour alone. Behind plain columns, pale bands for 80-89 and 90+ as well;
 * when the columns carry the band colour themselves the bands go (they muddied the chart) and the marks turn to dashed hairlines.
 */
function Zones({ y, L, W, R, bands = true }: { y: (v: number) => number; L: number; W: number; R: number; bands?: boolean }) {
  const marks: [number, string][] = [
    [90, "ดี 90"],
    [80, "ปกติ 80"],
  ];
  return (
    <g>
      {bands && <rect x={L} y={y(100)} width={W - L - R} height={y(90) - y(100)} fill={TONE_FILL.good} opacity={0.12} />}
      {bands && <rect x={L} y={y(90)} width={W - L - R} height={y(80) - y(90)} fill={TONE_FILL.ok} opacity={0.16} />}
      {marks.map(([k, t]) => (
        <g key={k}>
          <line x1={L} x2={W - R} y1={y(k)} y2={y(k)} stroke={EDGE} strokeDasharray={bands ? undefined : "4 4"} />
          <text x={W - R + 6} y={y(k) + 4} fontSize={12} fill={MUTED}>
            {t}
          </text>
        </g>
      ))}
    </g>
  );
}

/** ▲/▼ coloured, the words in ink; on a narrow slot only the arrow and the number (always “จุด”). */
function DeltaText({ x, y, d, short }: { x: number; y: number; d: number | null; short: boolean }) {
  if (d === null || d === 0) return null;
  const up = d > 0;
  return (
    <text x={x} y={y} textAnchor="middle" fontSize={12} fill={MUTED}>
      <tspan fill={up ? "var(--success)" : "var(--destructive)"}>{up ? "▲" : "▼"}</tspan> {short ? "" : up ? "ขึ้น " : "ลง "}
      {num(Math.abs(d))} จุด
    </text>
  );
}

const lastReal = (values: (number | null)[]) => values.reduce<number>((acc, v, i) => (v !== null ? i : acc), -1);

/**
 * One column per value, 24px thick and starting from 0, in a quiet grey with the latest in the accent colour. The value is printed on
 * the latest one only; the others are in the title of each column and in the list beside the chart. It measures its box and draws at
 * that width, so nothing scrolls sideways on a phone.
 */
export function ColumnChart({
  values,
  labels,
  onPick,
  label,
  height = 250,
  deltas,
  refValue,
  refLabel = "เฉลี่ยบริษัท",
  byBand = false,
}: {
  values: (number | null)[];
  labels: string[];
  onPick?: (i: number) => void;
  label: string;
  height?: number;
  /** The change shown under each column; by default the change from the column before. */
  deltas?: (number | null)[];
  /** A line across the columns (for example the company average). */
  refValue?: number | null;
  /** Caption for the reference line (e.g. เฉลี่ยทั้งบริษัท or the filtered group). */
  refLabel?: string;
  /**
   * Teams side by side (owner, 4 Dec 2026): every column takes its band colour (ดี / ปกติ / ควรดู, the same tokens as the band chips)
   * with its value on top and the band word under its name, instead of grey columns with only the last one coloured.
   */
  byBand?: boolean;
}) {
  return (
    <Measured plain label={label} min={240}>
      {(W) => {
        const H = height;
        const L = 34;
        const R = 62;
        // With band colours the company-average key sits above the plot (see below), so the plot starts lower to make room.
        const T = byBand ? 48 : 30;
        const n = values.length;
        const slot = (W - L - R) / Math.max(n, 1);
        const narrow = slot < 56;
        // The band word takes one more 16px line under each name.
        const B = (narrow ? 70 : 54) + (byBand ? 16 : 0);
        const y = (v: number) => T + (H - T - B) * (1 - Math.min(Math.max(v, 0), 100) / 100);
        const lastI = lastReal(values);
        const bw = Math.min(byBand ? 30 : 24, slot * 0.6);
        return (
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W }} role="img" aria-label={label}>
            <Zones y={y} L={L} W={W} R={R} bands={!byBand} />
            {[0, 50, 100].map((t) => (
              <g key={t}>
                <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={GRID} />
                <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill={MUTED}>
                  {t}
                </text>
              </g>
            ))}
            {refValue !== null && refValue !== undefined && (
              <g>
                <line x1={L} x2={W - R} y1={y(refValue)} y2={y(refValue)} stroke={TEXT} strokeOpacity={byBand ? 0.7 : 0.55} strokeWidth={byBand ? 1.5 : 1} />
                {byBand ? (
                  // Every column prints its value just above it, so a label on the line itself would sit on one of them: the key
                  // goes above the plot instead, a short piece of the same line and its words.
                  <g>
                    <line x1={L} x2={L + 18} y1={T - 26} y2={T - 26} stroke={TEXT} strokeOpacity={0.7} strokeWidth={1.5} />
                    <text x={L + 24} y={T - 22} fontSize={12} fontWeight={600} fill={TEXT}>
                      {refLabel} {num(refValue)}
                    </text>
                  </g>
                ) : (
                  <text x={L + 4} y={y(refValue) - 6} fontSize={12} fontWeight={600} fill={TEXT} stroke="var(--card)" strokeWidth={4} paintOrder="stroke">
                    {refLabel} {num(refValue)}
                  </text>
                )}
              </g>
            )}
            {values.map((v, i) => {
              const cx = L + slot * i + slot / 2;
              const prev = i > 0 ? values[i - 1] : null;
              const d = deltas ? (deltas[i] ?? null) : v !== null && prev !== null ? Math.round((v - prev) * 10) / 10 : null;
              const isLast = i === lastI;
              const parts = splitLabel(labels[i] ?? "", narrow);
              return (
                <g key={i} {...press(onPick && v !== null ? () => onPick(i) : undefined)} className={cn("group/col", onPick && v !== null && hit)} aria-label={v !== null ? `${labels[i]} เฉลี่ย ${num(v)}` : undefined}>
                  <title>{v !== null ? `${labels[i]}: ${num(v)} (${BAND_WORD[bandOf(v)]})` : `${labels[i]}: ไม่มีคะแนน`}</title>
                  <rect x={cx - slot / 2} y={T} width={slot} height={H - T - B} fill="transparent" />
                  {v !== null && (
                    <path
                      d={columnPath(cx - bw / 2, y(v), bw, y(0), 4)}
                      fill={byBand ? toneFill(v) : isLast ? BLUE : PREV}
                      opacity={byBand || isLast ? 1 : 0.5}
                      className={byBand ? "transition-opacity group-hover/col:opacity-80" : undefined}
                    />
                  )}
                  {v !== null && (byBand || isLast) && (
                    <text x={cx} y={y(v) - 8} textAnchor="middle" fontSize={byBand ? (narrow ? 12 : 13.5) : 18} fontWeight={700} fill={TEXT} stroke="var(--card)" strokeWidth={byBand ? 3 : 0} paintOrder="stroke">
                      {num(v)}
                    </text>
                  )}
                  {parts.map((p, k) => (
                    <text key={k} x={cx} y={H - B + 18 + k * 16} textAnchor="middle" fontSize={13} fontWeight={!byBand && isLast ? 600 : 400} fill={byBand || isLast ? TEXT : MUTED}>
                      {p}
                    </text>
                  ))}
                  {byBand && v !== null && (
                    <text x={cx} y={H - B + 18 + parts.length * 16} textAnchor="middle" fontSize={12} fontWeight={700} fill={`var(--band-${bandOf(v)}-fg)`}>
                      {BAND_WORD[bandOf(v)]}
                    </text>
                  )}
                  <DeltaText x={cx} y={H - B + 18 + (parts.length + (byBand ? 1 : 0)) * 16 + 2} d={d} short={narrow} />
                </g>
              );
            })}
          </svg>
        );
      }}
    </Measured>
  );
}

/** The seg-style toggle of the mock (a pill with two or three choices). */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-full bg-muted p-0.5 [scrollbar-width:none] print:hidden [&::-webkit-scrollbar]:hidden">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn("min-h-11 shrink-0 rounded-full px-3 text-sm whitespace-nowrap sm:px-4 md:min-h-9", o.value === value ? "bg-primary font-semibold text-primary-foreground shadow-sm" : "text-foreground/70 hover:text-foreground")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
