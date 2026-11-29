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

const TONE_FILL: Record<BandTone, string> = { good: "var(--status-normal-dot)", ok: "var(--status-late-dot)", watch: "var(--status-absent-dot)" };
export const toneFill = (percent: number): string => TONE_FILL[bandOf(percent)];

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const TEXT = "var(--foreground)";
const MUTED = "var(--muted-foreground)";
const GRID = "var(--chart-grid)";
const EDGE = "var(--border)";
const BLUE = "var(--chart-1)";

/** A chart is never drawn wider than this many times its own width: on a wide screen it stays readable instead of blowing up the axis text. */
const MAX_GROW = 1.25;

const hit = "cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]";
function press(fn?: () => void) {
  return fn
    ? { role: "button" as const, tabIndex: 0, onClick: fn, onKeyDown: (e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), fn()) }
    : {};
}

/** Wraps a chart so it never gets narrower than `min` pixels; the page scrolls sideways inside it instead. */
export function ChartBox({ min = 520, children }: { min?: number; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <div style={{ minWidth: min }}>{children}</div>
    </div>
  );
}

function scaleOf(n: number, W: number, H: number, L: number, R: number, T: number, B: number, lo: number, hi: number) {
  return {
    x: (i: number) => (n === 1 ? (L + W - R) / 2 : L + ((W - L - R) * i) / (n - 1)),
    y: (v: number) => T + (H - T - B) * (1 - (Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)),
  };
}

function ticks(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let t = Math.ceil(lo / 10) * 10; t <= hi; t += 10) out.push(t);
  return out;
}

const floorOf = (vals: (number | null)[], fallback = 60) => {
  const real = vals.filter((v): v is number => v !== null);
  return real.length && Math.min(...real) < fallback ? Math.max(0, Math.floor((Math.min(...real) - 5) / 10) * 10) : fallback;
};

/** The earlier rounds are a quiet grey; only the latest takes the accent (emphasis, not a colour per bar). */
const PREV = "var(--muted-foreground)";
const BAND_WORD: Record<BandTone, string> = { good: "ดี", ok: "ปกติ", watch: "ควรดู" };

/** "พ.ย. 69" -> "พ.ย." over "69" when the slot is too narrow for one line. */
function splitLabel(l: string, narrow: boolean): string[] {
  const i = l.lastIndexOf(" ");
  return narrow && i > 0 ? [l.slice(0, i), l.slice(i + 1)] : [l];
}

/** Pale bands behind the plot for 80-89 and 90+, with solid marks and words at 80 and 90, so the zones never rely on colour alone. */
function Zones({ y, L, W, R }: { y: (v: number) => number; L: number; W: number; R: number }) {
  const marks: [number, string][] = [
    [90, "ดี 90"],
    [80, "ปกติ 80"],
  ];
  return (
    <g>
      <rect x={L} y={y(100)} width={W - L - R} height={y(90) - y(100)} fill={TONE_FILL.good} opacity={0.12} />
      <rect x={L} y={y(90)} width={W - L - R} height={y(80) - y(90)} fill={TONE_FILL.ok} opacity={0.16} />
      {marks.map(([k, t]) => (
        <g key={k}>
          <line x1={L} x2={W - R} y1={y(k)} y2={y(k)} stroke={EDGE} />
          <text x={W - R + 6} y={y(k) + 4} fontSize={12} fill={MUTED}>
            {t}
          </text>
        </g>
      ))}
    </g>
  );
}

/** ▲/▼ coloured, the words in ink; on a narrow slot only the arrow and the number. */
function DeltaText({ x, y, d, short }: { x: number; y: number; d: number | null; short: boolean }) {
  if (d === null || d === 0) return null;
  const up = d > 0;
  return (
    <text x={x} y={y} textAnchor="middle" fontSize={12} fill={MUTED}>
      <tspan fill={up ? "var(--success)" : "var(--destructive)"}>{up ? "▲" : "▼"}</tspan> {short ? "" : up ? "ขึ้น " : "ลง "}
      {num(Math.abs(d))}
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
}) {
  return (
    <Measured plain label={label} min={240}>
      {(W) => {
        const H = height;
        const L = 34;
        const R = 62;
        const T = 30;
        const n = values.length;
        const slot = (W - L - R) / Math.max(n, 1);
        const narrow = slot < 56;
        const B = narrow ? 70 : 54;
        const y = (v: number) => T + (H - T - B) * (1 - Math.min(Math.max(v, 0), 100) / 100);
        const lastI = lastReal(values);
        const bw = Math.min(24, slot * 0.6);
        return (
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W }} role="img" aria-label={label}>
            <Zones y={y} L={L} W={W} R={R} />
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
                <line x1={L} x2={W - R} y1={y(refValue)} y2={y(refValue)} stroke={TEXT} strokeOpacity={0.55} />
                <text x={L + 4} y={y(refValue) - 6} fontSize={12} fontWeight={600} fill={TEXT} stroke="var(--card)" strokeWidth={4} paintOrder="stroke">
                  เฉลี่ยบริษัท {num(refValue)}
                </text>
              </g>
            )}
            {values.map((v, i) => {
              const cx = L + slot * i + slot / 2;
              const prev = i > 0 ? values[i - 1] : null;
              const d = deltas ? (deltas[i] ?? null) : v !== null && prev !== null ? Math.round((v - prev) * 10) / 10 : null;
              const isLast = i === lastI;
              const parts = splitLabel(labels[i] ?? "", narrow);
              return (
                <g key={i} {...press(onPick && v !== null ? () => onPick(i) : undefined)} className={onPick && v !== null ? hit : undefined} aria-label={v !== null ? `${labels[i]} เฉลี่ย ${num(v)}` : undefined}>
                  <title>{v !== null ? `${labels[i]}: ${num(v)} (${BAND_WORD[bandOf(v)]})` : `${labels[i]}: ไม่มีคะแนน`}</title>
                  <rect x={cx - slot / 2} y={T} width={slot} height={H - T - B} fill="transparent" />
                  {v !== null && <path d={columnPath(cx - bw / 2, y(v), bw, y(0), 4)} fill={isLast ? BLUE : PREV} opacity={isLast ? 1 : 0.5} />}
                  {v !== null && isLast && (
                    <text x={cx} y={y(v) - 9} textAnchor="middle" fontSize={18} fontWeight={700} fill={TEXT}>
                      {num(v)}
                    </text>
                  )}
                  {parts.map((p, k) => (
                    <text key={k} x={cx} y={H - B + 18 + k * 16} textAnchor="middle" fontSize={13} fontWeight={isLast ? 600 : 400} fill={isLast ? TEXT : MUTED}>
                      {p}
                    </text>
                  ))}
                  <DeltaText x={cx} y={H - B + 18 + parts.length * 16 + 2} d={d} short={narrow} />
                </g>
              );
            })}
          </svg>
        );
      }}
    </Measured>
  );
}

function curve(pts: [number, number][]): string {
  let d = `M${pts[0]![0].toFixed(1)},${pts[0]![1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]!.toFixed(1)},${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)},${c2[1]!.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

/**
 * The same rounds as a smooth 2px line over the zoomed axis (70 to 100, or lower when a score is lower), marked "ซูมแกน" so the drop is
 * never mistaken for a column from zero. Dots are 8px or more with a ring in the card colour; the value is printed on the latest only.
 */
export function SmoothLine({ values, labels, onPick, label }: { values: (number | null)[]; labels: string[]; onPick?: (i: number) => void; label: string }) {
  return (
    <Measured plain label={label} min={240}>
      {(W) => {
        const H = 232;
        const L = 34;
        const R = 62;
        const T = 34;
        const n = values.length;
        const slot = (W - L - R) / Math.max(n, 1);
        const narrow = slot < 56;
        const B = narrow ? 70 : 54;
        const lo = Math.min(70, floorOf(values, 70));
        const y = (v: number) => T + (H - T - B) * (1 - (Math.min(Math.max(v, lo), 100) - lo) / (100 - lo));
        const real = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null);
        const lastI = lastReal(values);
        const pts = real.map((p): [number, number] => [L + slot * p.i + slot / 2, y(p.v)]);
        return (
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W }} role="img" aria-label={label}>
            <Zones y={y} L={L} W={W} R={R} />
            {[lo, 100].map((t) => (
              <g key={t}>
                <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={GRID} />
                <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill={MUTED}>
                  {t}
                </text>
              </g>
            ))}
            <rect x={L} y={4} width={132} height={22} rx={11} fill={TONE_FILL.ok} opacity={0.2} />
            <text x={L + 66} y={19} textAnchor="middle" fontSize={12} fontWeight={600} fill={TEXT}>
              ซูมแกน {lo} ถึง 100
            </text>
            {pts.length > 1 && <path d={curve(pts)} fill="none" stroke={BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
            {values.map((v, i) => {
              const cx = L + slot * i + slot / 2;
              const prev = i > 0 ? values[i - 1] : null;
              const d = v !== null && prev !== null ? Math.round((v - prev) * 10) / 10 : null;
              const isLast = i === lastI;
              const parts = splitLabel(labels[i] ?? "", narrow);
              return (
                <g key={i} {...press(onPick && v !== null ? () => onPick(i) : undefined)} className={onPick && v !== null ? hit : undefined} aria-label={v !== null ? `${labels[i]} เฉลี่ย ${num(v)}` : undefined}>
                  <title>{v !== null ? `${labels[i]}: ${num(v)} (${BAND_WORD[bandOf(v)]})` : `${labels[i]}: ไม่มีคะแนน`}</title>
                  <rect x={cx - slot / 2} y={T} width={slot} height={H - T - B} fill="transparent" />
                  {v !== null && <circle cx={cx} cy={y(v)} r={isLast ? 6 : 4.5} fill={isLast ? BLUE : PREV} opacity={isLast ? 1 : 0.7} stroke="var(--card)" strokeWidth={2} />}
                  {v !== null && isLast && (
                    <text x={cx} y={y(v) - 13} textAnchor="middle" fontSize={18} fontWeight={700} fill={TEXT}>
                      {num(v)}
                    </text>
                  )}
                  {parts.map((p, k) => (
                    <text key={k} x={cx} y={H - B + 18 + k * 16} textAnchor="middle" fontSize={13} fontWeight={isLast ? 600 : 400} fill={isLast ? TEXT : MUTED}>
                      {p}
                    </text>
                  ))}
                  <DeltaText x={cx} y={H - B + 18 + parts.length * 16 + 2} d={d} short={narrow} />
                </g>
              );
            })}
          </svg>
        );
      }}
    </Measured>
  );
}

export interface PairRow {
  name: string;
  a: number | null;
  b: number | null;
  onPick?: () => void;
}

/** Two columns per group (earlier in grey, later coloured by band) with the change under the name; the axis starts at 50 so differences show. */
export function PairedColumns({ rows, label, legend }: { rows: PairRow[]; label: string; legend?: [earlier: string, later: string] }) {
  const W = Math.max(560, 80 * rows.length + 60);
  const H = 300;
  const L = 36;
  const R = 10;
  const T = 26;
  const B = 58;
  const lo = 50;
  const slot = (W - L - R) / Math.max(rows.length, 1);
  const bw = Math.min(30, slot * 0.34);
  const { y } = scaleOf(2, W, H, L, R, T, B, lo, 100);
  return (
    <div>
      {legend && (
        <p className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: "var(--chart-muted-bar)" }} aria-hidden="true" />
            แท่งเทา = {legend[0]}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: "var(--status-normal-dot)" }} aria-hidden="true" />
            แท่งสี = {legend[1]}
          </span>
        </p>
      )}
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W * MAX_GROW }} role="img" aria-label={label}>
      {ticks(lo, 100).map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={GRID} />
          <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize={12} fill={MUTED}>
            {t}
          </text>
        </g>
      ))}
      {rows.map((r, i) => {
        const cx = L + slot * i + slot / 2;
        const d = r.a !== null && r.b !== null ? Math.round((r.b - r.a) * 10) / 10 : null;
        return (
          <g key={`${r.name}-${i}`} {...press(r.onPick)} className={r.onPick ? hit : undefined} aria-label={`ดู ${r.name}`}>
            <rect x={cx - slot / 2 + 2} y={T} width={slot - 4} height={H - B - T} fill={i % 2 ? "var(--muted)" : "transparent"} opacity={0.5} />
            {r.a !== null && <rect x={cx - bw - 1} y={y(r.a)} width={bw} height={H - B - y(r.a)} rx={4} fill="var(--chart-muted-bar)" />}
            {r.b !== null && <rect x={cx + 1} y={y(r.b)} width={bw} height={H - B - y(r.b)} rx={4} fill={toneFill(r.b)} />}
            {r.a !== null && (
              <text x={cx - bw / 2 - 1} y={y(r.a) - 5} textAnchor="middle" fontSize={12} fill={MUTED}>
                {num(r.a)}
              </text>
            )}
            {r.b !== null && (
              <text x={cx + bw / 2 + 1} y={y(r.b) - 5} textAnchor="middle" fontSize={12} fontWeight={700} fill={TEXT}>
                {num(r.b)}
              </text>
            )}
            <text x={cx} y={H - 38} textAnchor="middle" fontSize={12} fill={TEXT}>
              {r.name.length > 11 ? `${r.name.slice(0, 10)}…` : r.name}
            </text>
            {d !== null && (
              <text x={cx} y={H - 20} textAnchor="middle" fontSize={12} fontWeight={600} fill={d < 0 ? "var(--destructive)" : d > 0 ? "var(--success)" : MUTED}>
                {d < 0 ? "▼" : d > 0 ? "▲" : "–"} {num(Math.abs(d))}
              </text>
            )}
          </g>
        );
      })}
    </svg>
    </div>
  );
}

/**
 * One team over the rounds: a 2px line with hairlines at 80 and 90, the value printed on the latest dot only, and the first and last
 * round named under it. Cards that sit side by side pass the same `lo` so their lines can be compared.
 */
export function Sparkline({ values, labels, label, lo: loProp }: { values: (number | null)[]; labels?: string[]; label: string; lo?: number }) {
  const real = values.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null);
  if (real.length === 0) return null;
  const last = real[real.length - 1]!;
  return (
    <Measured plain label={label} min={160}>
      {(W) => {
        const H = 112;
        const L = 14;
        const R = 14;
        const T = 26;
        const B = 30;
        const n = values.length;
        const lo = loProp ?? Math.min(70, floorOf(values, 70));
        const x = (i: number) => (n === 1 ? (L + W - R) / 2 : L + ((W - L - R) * i) / (n - 1));
        const y = (v: number) => T + (H - T - B) * (1 - (Math.min(Math.max(v, lo), 100) - lo) / (100 - lo));
        const pts = real.map((p): [number, number] => [x(p.i), y(p.v)]);
        const firstI = real[0]!.i;
        return (
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W }} role="img" aria-label={label}>
            {[80, 90].filter((t) => t >= lo).map((t) => (
              <line key={t} x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={GRID} />
            ))}
            {pts.length > 1 && <path d={curve(pts)} fill="none" stroke={BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
            {real.map((p) => {
              const isLast = p === last;
              return (
                <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={isLast ? 5 : 4} fill={isLast ? BLUE : PREV} opacity={isLast ? 1 : 0.7} stroke="var(--card)" strokeWidth={2}>
                  <title>{`${labels?.[p.i] ?? `รอบที่ ${p.i + 1}`}: ${num(p.v)} (${BAND_WORD[bandOf(p.v)]})`}</title>
                </circle>
              );
            })}
            <text x={x(last.i) - 2} y={y(last.v) - 11} textAnchor={real.length === 1 ? "middle" : "end"} fontSize={14} fontWeight={700} fill={TEXT}>
              {num(last.v)}
            </text>
            {labels && labels[firstI] && real.length > 1 && (
              <text x={x(firstI)} y={H - 10} textAnchor="start" fontSize={12} fill={MUTED}>
                {labels[firstI]}
              </text>
            )}
            {labels && labels[last.i] && (
              <text x={x(last.i)} y={H - 10} textAnchor={real.length === 1 ? "middle" : "end"} fontSize={12} fill={MUTED}>
                {labels[last.i]}
              </text>
            )}
          </svg>
        );
      }}
    </Measured>
  );
}

/** The seg-style toggle of the mock (a pill with two or three choices). */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-full bg-muted p-0.5 print:hidden">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn("min-h-11 rounded-full px-4 text-sm md:min-h-9", o.value === value ? "bg-card font-semibold text-primary shadow-sm" : "text-muted-foreground hover:text-foreground")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
