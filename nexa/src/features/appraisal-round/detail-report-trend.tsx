"use client";

import { useRef, useState } from "react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { Measured } from "./detail-report-charts";
import { CARD_TITLE } from "./detail-report-svg";
import { fmt } from "./detail-report-tables";
import { axisLow, monotonePath, stepsOf } from "./detail-report-trend-rules";

/**
 * The month-by-month score chart of the evaluation report, drawn like the daily sales chart of the warehouse dashboard the owner
 * pointed to (teamklang-warehouse-kpi ยอดขาย): one smooth line with filled points ringed in white and the value over each point, its
 * comparison lines (a team average, the company average) dashed beside it, 80 and 90 as quiet dashed hairlines, and behind the line
 * the number of people with a score each month as columns on their own axis at the right (คน), labelled, so a month with few people
 * is seen at once. The change from the month before is in the line under the title and in the hover box. It measures its box, so
 * nothing scrolls sideways on a phone. Display only: every number is a score already calculated.
 */

export interface TrendSeries {
  key: string;
  name: string;
  values: (number | null)[];
  /** A CSS colour (the --trend-* tokens, so dark mode has its own steps). */
  color: string;
  dash?: string;
  /** A short name written in the line's colour at its right end (wide charts only), so the lines are told apart without the legend. */
  endLabel?: string;
}

/** Baselines of the right-end labels: at each line's last value, pushed down so no two are closer than `gap` px. */
export function spreadEnds(ys: number[], gap = 16): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const out = new Array<number>(ys.length);
  let prev = -Infinity;
  for (const { y, i } of order) {
    const at = Math.max(y, prev + gap);
    out[i] = at;
    prev = at;
  }
  return out;
}

const INK = "var(--foreground)";
const MUTED = "var(--muted-foreground)";
const GRID = "var(--chart-grid)";
const HAIR = "var(--border)";
const UP = "var(--status-normal-dot)";
const DOWN = "var(--status-absent-dot)";
/** The people-count columns behind the line: the light blue of the comparison scale, see-through. */
const COUNT = "var(--trend-2)";
/** Light enough that the line and its white-ringed points stay clearly in front, in light and dark mode. */
const COUNT_OPACITY = 0.38;

const signed = (d: number) => (d === 0 ? "0" : `${d > 0 ? "+" : "−"}${fmt(Math.abs(d))}`);
const shortMonth = (l: string) => l.replace(/ \d{2}$/, "");
const lastReal = (v: (number | null)[]) => v.reduce<number>((acc, x, i) => (x !== null ? i : acc), -1);

/** Runs of months that have a score, so a gap in someone's history is a gap in the line, not a bridge. */
function runs(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): [number, number][][] {
  const out: [number, number][][] = [];
  let cur: [number, number][] = [];
  values.forEach((v, i) => {
    if (v === null) {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push([x(i), y(v)]);
  });
  if (cur.length) out.push(cur);
  return out;
}

export function Triangle({ up, className }: { up: boolean; className?: string }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className={cn("inline-block shrink-0", className)}>
      <path d={up ? "M5 1.5 9 7.5H1z" : "M5 8.5 1 2.5h8z"} fill={up ? UP : DOWN} />
    </svg>
  );
}

/** A round step for the people axis: 1, 2, 5, 10, 20, 50… so about four ticks cover the largest count. */
function countStep(max: number): number {
  const raw = Math.max(1, max / 4);
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
}

export function TrendChart({
  labels,
  main,
  compare = [],
  counts,
  label,
}: {
  labels: string[];
  main: TrendSeries;
  compare?: TrendSeries[];
  /** People with a score each month, drawn as columns behind the line on their own axis at the right (คน). */
  counts?: (number | null)[];
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  // The box width is read in the pointer handler and kept with the hover, so nothing measures the page while rendering.
  const [hover, setHover] = useState<{ i: number; x: number; y: number; w: number } | null>(null);
  const n = labels.length;
  if (n === 0) return null;
  const steps = stepsOf(main.values);
  const hasCounts = !!counts && counts.some((c) => c !== null && c > 0);

  return (
    <div ref={box} className="relative">
      <Measured plain label={label} min={280}>
        {(W) => {
          const narrow = W < 560;
          const L = 42;
          // Lines that name themselves at their right end, on a wide chart without the people axis (which uses that side).
          const ends = [main, ...compare].filter((s) => s.endLabel && lastReal(s.values) >= 0);
          const showEnds = !narrow && !hasCounts && ends.length > 0;
          const R = hasCounts ? (narrow ? 34 : 46) : showEnds ? 104 : narrow ? 12 : 20;
          const T = 26;
          // The plot grows with the card (0.34 of its width, 220 to 360px), so the line keeps its shape in a wide card.
          const PH = narrow ? 210 : Math.round(Math.min(360, Math.max(240, W * 0.34)));
          const SW = narrow ? 2.75 : 3.25;
          const iw = W - L - R;
          const cw = iw / n;
          const x = (i: number) => L + cw * (i + 0.5);
          const plotB = T + PH;
          const H = plotB + 34;
          // The axis starts just under the lowest score, at 80 or lower so the ปกติ line stays in view.
          const lo = Math.min(80, axisLow([main.values, ...compare.map((c) => c.values)]));
          const y = (v: number) => T + PH * (1 - (Math.min(Math.max(v, lo), 100) - lo) / (100 - lo));
          const tick = 100 - lo > 30 ? 10 : 5;
          const ticks: number[] = [];
          for (let v = lo; v <= 100; v += tick) ticks.push(v);
          const cMax = hasCounts ? Math.max(...counts!.map((c) => c ?? 0)) : 0;
          const cStep = countStep(cMax);
          const cTop = Math.max(cStep, Math.ceil(cMax / cStep) * cStep);
          // Columns reach at most 80% of the plot, so the line above them stays clear.
          const cy = (c: number) => plotB - (PH * 0.8 * c) / cTop;
          const cTicks: number[] = [];
          for (let c = 0; c <= cTop; c += cStep) cTicks.push(c);
          const bw = Math.max(10, Math.min(26, cw * 0.16));
          // With a year of months the labels would touch: drop the year when a month's space is under 58px, then show every 2nd or 3rd month
          // when even the short name does not fit.
          const shortLabels = narrow || cw < 58;
          const every = Math.max(1, Math.ceil((shortLabels ? 34 : 58) / cw));
          const mainRuns = runs(main.values, x, y);
          const last = lastReal(main.values);
          // Month names are thinned counting back from the latest month that has a score, so that month always keeps its name.
          const anchor = last >= 0 ? last : n - 1;

          return (
            <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="group" aria-label={label} className="block max-w-full overflow-visible">
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={L} x2={L + iw} y1={y(v)} y2={y(v)} stroke={GRID} strokeDasharray={v === lo ? undefined : "3 4"} />
                  <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={narrow ? 12.5 : 13.5} fill={MUTED} className="tabular-nums">
                    {v}
                  </text>
                </g>
              ))}
              <text x={L - 8} y={T - 12} textAnchor="end" fontSize={12} fill={MUTED}>
                %
              </text>
              {hasCounts && (
                <>
                  {cTicks.map((c) => (
                    <text key={c} x={L + iw + 8} y={cy(c) + 4} fontSize={narrow ? 12 : 13} fill={MUTED} className="tabular-nums">
                      {c}
                    </text>
                  ))}
                  <text x={L + iw + 8} y={T - 12} fontSize={12} fill={MUTED}>
                    คน
                  </text>
                  {counts!.map((c, i) =>
                    c ? <rect key={i} x={x(i) - bw / 2} y={cy(c)} width={bw} height={plotB - cy(c)} rx={Math.min(6, bw / 2)} fill={COUNT} fillOpacity={COUNT_OPACITY} /> : null,
                  )}
                </>
              )}
              {([[90, "ดี 90"], [80, "ปกติ 80"]] as const).map(([v, t]) =>
                v > lo ? (
                  <g key={v}>
                    <line x1={L} x2={L + iw} y1={y(v)} y2={y(v)} stroke={HAIR} strokeDasharray="4 4" />
                    <text x={L + 6} y={y(v) - 6} fontSize={narrow ? 12.5 : 13.5} fontWeight={500} fill={MUTED} stroke="var(--card)" strokeWidth={4} paintOrder="stroke">
                      {t}
                    </text>
                  </g>
                ) : null,
              )}
              {labels.map((l, i) =>
                (((anchor - i) % every) + every) % every === 0 ? (
                  <text key={i} x={x(i)} y={plotB + 24} textAnchor="middle" fontSize={narrow ? 13.5 : 14.5} fontWeight={i === last ? 700 : 400} fill={i === last ? INK : MUTED}>
                    {shortLabels ? shortMonth(l) : l}
                  </text>
                ) : null,
              )}
              {compare.map((c) =>
                runs(c.values, x, y).map((r, k) =>
                  r.length > 1 ? <path key={`${c.key}${k}`} d={monotonePath(r)} fill="none" stroke={c.color} strokeWidth={narrow ? 2 : 2.5} strokeDasharray={c.dash} strokeLinecap="round" /> : null,
                ),
              )}
              {mainRuns.map((r, k) => (r.length > 1 ? <path key={`m${k}`} d={monotonePath(r)} fill="none" stroke={main.color} strokeWidth={SW} strokeLinecap="round" strokeLinejoin="round" /> : null))}
              {main.values.map((v, i) =>
                v === null ? null : (
                  <g key={i}>
                    {/* A filled point with a white ring, and its value above it. */}
                    <circle cx={x(i)} cy={y(v)} r={i === last ? (narrow ? 5.5 : 6.5) : narrow ? 4 : 5} fill={main.color} stroke="var(--card)" strokeWidth={2} />
                    <text
                      x={x(i)}
                      y={y(v) - 13}
                      textAnchor="middle"
                      fontSize={i === last ? (narrow ? 14 : 16) : narrow ? 12 : 13.5}
                      fontWeight={i === last ? 700 : 600}
                      fill={INK}
                      stroke="var(--card)"
                      strokeWidth={4}
                      paintOrder="stroke"
                      className="tabular-nums"
                    >
                      {narrow && i !== last && n > 4 ? "" : fmt(v)}
                    </text>
                  </g>
                ),
              )}
              {showEnds &&
                (() => {
                  const ys = spreadEnds(ends.map((s) => y(s.values[lastReal(s.values)] as number) + 4));
                  return ends.map((s, k) => (
                    <text key={`end-${s.key}`} x={L + iw + 10} y={ys[k]} fontSize={13} fontWeight={700} fill={s.color} stroke="var(--card)" strokeWidth={3} paintOrder="stroke">
                      {s.endLabel}
                    </text>
                  ));
                })()}
              {hover && <line x1={x(hover.i)} x2={x(hover.i)} y1={T} y2={plotB} stroke={MUTED} strokeOpacity={0.5} />}
              {labels.map((l, i) => (
                <rect
                  key={i}
                  x={L + cw * i}
                  y={T}
                  width={cw}
                  height={H - T}
                  fill="transparent"
                  tabIndex={0}
                  role="img"
                  className="outline-none focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
                  aria-label={`${l}: ${main.name} ${main.values[i] === null ? "ไม่มีคะแนน" : fmt(main.values[i] as number)}${compare.map((c) => `, ${c.name} ${c.values[i] === null ? "ไม่มีคะแนน" : fmt(c.values[i] as number)}`).join("")}${hasCounts ? `, ได้คะแนน ${counts![i] ?? 0} คน` : ""}`}
                  onPointerMove={(e) => {
                    const b = box.current?.getBoundingClientRect();
                    if (b) setHover({ i, x: e.clientX - b.left, y: e.clientY - b.top, w: b.width });
                  }}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover({ i, x: x(i), y: T + 20, w: W })}
                  onBlur={() => setHover(null)}
                />
              ))}
            </svg>
          );
        }}
      </Measured>
      {hover && (
        <div
          // A fixed width (16rem), so keeping it inside the chart is exact whatever the names in it.
          className="pointer-events-none absolute z-10 w-64 max-w-full rounded-lg border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
          style={{ left: Math.max(0, Math.min(hover.x + 14, hover.w - 256)), top: Math.max(0, hover.y - 24) }}
        >
          <b className="mb-0.5 block text-base">{labels[hover.i]}</b>
          <div className="flex justify-between gap-4 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block size-2 rounded-full" style={{ background: main.color }} aria-hidden="true" />
              {main.name}
            </span>
            <b>{main.values[hover.i] === null ? "-" : fmt(main.values[hover.i] as number)}</b>
          </div>
          {steps[hover.i] != null && (
            <div className="flex justify-between gap-4 pl-3.5 text-muted-foreground tabular-nums">
              <span>จากเดือนก่อน</span>
              <span>{signed(steps[hover.i] as number)}</span>
            </div>
          )}
          {compare.map((c) => (
            <div key={c.key} className="flex justify-between gap-4 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block size-2 rounded-full" style={{ background: c.color }} aria-hidden="true" />
                {c.name}
              </span>
              <span>{c.values[hover.i] === null ? "-" : fmt(c.values[hover.i] as number)}</span>
            </div>
          ))}
          {hasCounts && (
            <div className="flex justify-between gap-4 text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block size-2 rounded-sm" style={{ background: COUNT, opacity: COUNT_OPACITY }} aria-hidden="true" />
                ได้คะแนน
              </span>
              <span>{counts![hover.i] ?? 0} คน</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The card around the chart: the title with one plain sentence for the latest month, an optional control on the right (who to look
 * at), the chart, a legend centred under it where the comparison lines switch on and off, and a table twin.
 */
export function TrendCard({
  title,
  labels,
  main,
  compare = [],
  counts,
  headerRight,
  className,
}: {
  title: string;
  labels: string[];
  main: TrendSeries;
  compare?: TrendSeries[];
  /** People with a score each month (columns behind the line); left out on a person's own chart. */
  counts?: (number | null)[];
  headerRight?: React.ReactNode;
  className?: string;
}) {
  const [off, setOff] = useState<string[]>([]);
  const [table, setTable] = useState(false);
  const visible = compare.filter((c) => !off.includes(c.key));
  const steps = stepsOf(main.values);
  const last = lastReal(main.values);
  const v = last >= 0 ? (main.values[last] as number) : null;
  const d = last >= 0 ? steps[last] ?? null : null;

  return (
    <Card className={cn("gap-2 p-4 md:p-5 print:break-inside-avoid", className)}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <h3 className={CARD_TITLE}>{title}</h3>
          {v !== null && (
            <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              {labels[last]} <b className="text-foreground tabular-nums">{fmt(v)}%</b>
              {d !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <Triangle up={d >= 0} />
                  <span>{d === 0 ? "เท่าเดิม" : `${d > 0 ? "เพิ่มขึ้น" : "ลดลง"} ${fmt(Math.abs(d))} จุดจากเดือนก่อน`}</span>
                </>
              )}
            </p>
          )}
        </div>
        {headerRight && <div className="w-full sm:ml-auto sm:w-auto">{headerRight}</div>}
      </div>
      <TrendChart labels={labels} main={main} compare={visible} counts={counts} label={`${title}: ${main.name} ${labels.map((l, i) => `${l} ${fmt(main.values[i] ?? null)}`).join(", ")}`} />
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5 text-sm text-muted-foreground">
        <span className="inline-flex min-h-8 items-center gap-1.5">
          <svg width="22" height="10" aria-hidden="true">
            <line x1="1" x2="21" y1="5" y2="5" stroke={main.color} strokeWidth="3" strokeLinecap="round" />
            <circle cx="11" cy="5" r="3.5" fill={main.color} stroke="var(--card)" strokeWidth="1.5" />
          </svg>
          {main.name}
        </span>
        {compare.map((c) => {
          const on = !off.includes(c.key);
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={on}
              onClick={() => setOff(on ? [...off, c.key] : off.filter((k) => k !== c.key))}
              className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-sm hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring md:min-h-8", !on && "opacity-40")}
            >
              <svg width="22" height="10" aria-hidden="true">
                <line x1="1" x2="21" y1="5" y2="5" stroke={c.color} strokeWidth="2" strokeDasharray={c.dash} />
              </svg>
              {c.name}
            </button>
          );
        })}
        {counts && counts.some((c) => c !== null && c > 0) && (
          <span className="inline-flex min-h-8 items-center gap-1.5">
            <i className="inline-block h-3 w-2.5 rounded-sm" style={{ background: COUNT, opacity: COUNT_OPACITY }} aria-hidden="true" />
            จำนวนคนที่ได้คะแนน (แกนขวา)
          </span>
        )}
      </div>
      <div className="flex justify-end print:hidden">
        <button type="button" onClick={() => setTable((t) => !t)} aria-expanded={table} className="min-h-11 rounded-sm px-1 text-sm text-muted-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-ring md:min-h-8">
          {table ? "ซ่อนตาราง" : "ดูเป็นตาราง"}
        </button>
      </div>
      {table && (
        <div className="relative overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[420px] border-collapse text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium" />
                {labels.map((l) => (
                  <th key={l} className="px-3 py-2 text-right font-medium">
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-border">
                <td className="px-3 py-2 font-medium">{main.name}</td>
                {main.values.map((x, i) => (
                  <td key={i} className="px-3 py-2 text-right tabular-nums">
                    {fmt(x)}
                  </td>
                ))}
              </tr>
              <tr className="border-t border-border">
                <td className="px-3 py-2 text-muted-foreground">เปลี่ยนจากเดือนก่อน</td>
                {steps.map((x, i) => (
                  <td key={i} className="px-3 py-2 text-right tabular-nums">
                    {x === null ? "-" : signed(x)}
                  </td>
                ))}
              </tr>
              {compare.map((c) => (
                <tr key={c.key} className="border-t border-border">
                  <td className="px-3 py-2">{c.name}</td>
                  {c.values.map((x, i) => (
                    <td key={i} className="px-3 py-2 text-right tabular-nums">
                      {fmt(x)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
