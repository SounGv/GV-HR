"use client";

import { useRef, useState } from "react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { Measured } from "./detail-report-charts";
import { CARD_TITLE } from "./detail-report-svg";
import { fmt } from "./detail-report-tables";
import { axisLow, monotonePath, stepScale, stepsOf } from "./detail-report-trend-rules";

/**
 * The month-by-month score chart of the evaluation report (mock-score-trend-v7.html, after the owner's reference dashboard): one smooth
 * line for whoever is being looked at with a light tint under it, its comparison lines (a team average, the company average) beside
 * it, 80 and 90 as quiet dashed hairlines with their words, the value written only at the end of each line, and thin up and down bars
 * under the line for how far the main line moved from the month before. No zone fills, no month lanes, no second axis. It measures its
 * box, so nothing scrolls sideways on a phone. Display only: every number is a score already calculated.
 */

export interface TrendSeries {
  key: string;
  name: string;
  values: (number | null)[];
  /** A CSS colour (the --trend-* tokens, so dark mode has its own steps). */
  color: string;
  dash?: string;
}

const INK = "var(--foreground)";
const MUTED = "var(--muted-foreground)";
const GRID = "var(--chart-grid)";
const HAIR = "var(--border)";
const UP = "var(--status-normal-dot)";
const DOWN = "var(--status-absent-dot)";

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

export function TrendChart({ labels, main, compare = [], label }: { labels: string[]; main: TrendSeries; compare?: TrendSeries[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  // The box width is read in the pointer handler and kept with the hover, so nothing measures the page while rendering.
  const [hover, setHover] = useState<{ i: number; x: number; y: number; w: number } | null>(null);
  const n = labels.length;
  if (n === 0) return null;
  const steps = stepsOf(main.values);

  return (
    <div ref={box} className="relative">
      <Measured plain label={label} min={280}>
        {(W) => {
          const narrow = W < 560;
          const L = 42;
          const R = narrow ? 14 : 112;
          const T = 14;
          // On a computer the plot grows with the card (about 0.28 of its width, 300 to 420px), so a wide card does not flatten the line.
          const PH = narrow ? 200 : Math.round(Math.min(420, Math.max(300, W * 0.28)));
          const SW = narrow ? 2.75 : 4;
          const G = narrow ? 48 : 52;
          const BH = narrow ? 80 : 92;
          const iw = W - L - R;
          const cw = iw / n;
          const x = (i: number) => L + cw * (i + 0.5);
          const plotB = T + PH;
          const bandT = plotB + G;
          const base = bandT + BH / 2;
          const H = bandT + BH + 6;
          // The axis starts just under the lowest score, at 80 or lower so the ปกติ line stays in view; starting at 75 for scores in the 90s left a flat line.
          const lo = Math.min(80, axisLow([main.values, ...compare.map((c) => c.values)]));
          const y = (v: number) => T + PH * (1 - (Math.min(Math.max(v, lo), 100) - lo) / (100 - lo));
          const tick = 100 - lo > 30 ? 10 : 5;
          const ticks: number[] = [];
          for (let v = lo; v <= 100; v += tick) ticks.push(v);
          const mx = stepScale(steps);
          const mainRuns = runs(main.values, x, y);
          const last = lastReal(main.values);
          type End = { y: number; value: number; name: string; isMain: boolean };
          const ends: End[] = [];
          if (last >= 0) ends.push({ y: y(main.values[last] as number), value: main.values[last] as number, name: "", isMain: true });
          for (const c of compare) {
            const li = lastReal(c.values);
            if (li >= 0) ends.push({ y: y(c.values[li] as number), value: c.values[li] as number, name: c.key === "co" ? "บริษัท" : "ทีม", isMain: false });
          }
          ends.sort((a, b) => a.y - b.y);
          for (let i = 1; i < ends.length; i++) if (ends[i]!.y - ends[i - 1]!.y < 18) ends[i]!.y = ends[i - 1]!.y + 18;

          return (
            <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label} className="block max-w-full overflow-visible">
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={L} x2={L + iw} y1={y(v)} y2={y(v)} stroke={GRID} strokeDasharray={v === lo ? undefined : "3 4"} />
                  <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={narrow ? 13 : 14} fill={MUTED} className="tabular-nums">
                    {v}
                  </text>
                </g>
              ))}
              {([[90, "ดี 90"], [80, "ปกติ 80"]] as const).map(([v, t]) =>
                v > lo ? (
                  <g key={v}>
                    <line x1={L} x2={L + iw} y1={y(v)} y2={y(v)} stroke={HAIR} strokeDasharray="4 4" />
                    <text x={L + 6} y={y(v) - 6} fontSize={narrow ? 13 : 14} fontWeight={500} fill={MUTED}>
                      {t}
                    </text>
                  </g>
                ) : null,
              )}
              {labels.map((l, i) => (
                <text key={i} x={x(i)} y={plotB + 24} textAnchor="middle" fontSize={narrow ? 14 : 15} fontWeight={i === last ? 700 : 400} fill={i === last ? INK : MUTED}>
                  {narrow ? shortMonth(l) : l}
                </text>
              ))}
              {mainRuns.map((r, k) =>
                r.length > 1 ? <path key={`a${k}`} d={`${monotonePath(r)}L${r[r.length - 1]![0]},${plotB}L${r[0]![0]},${plotB}Z`} fill={main.color} fillOpacity={0.08} /> : null,
              )}
              {compare.map((c) =>
                runs(c.values, x, y).map((r, k) =>
                  r.length > 1 ? <path key={`${c.key}${k}`} d={monotonePath(r)} fill="none" stroke={c.color} strokeWidth={narrow ? 2 : 2.5} strokeDasharray={c.dash} strokeLinecap="round" /> : null,
                ),
              )}
              {mainRuns.map((r, k) => (r.length > 1 ? <path key={`m${k}`} d={monotonePath(r)} fill="none" stroke={main.color} strokeWidth={SW} strokeLinecap="round" /> : null))}
              {main.values.map((v, i) =>
                v === null ? null : i === last ? (
                  <g key={i}>
                    <circle cx={x(i)} cy={y(v)} r={narrow ? 9 : 12} fill={main.color} fillOpacity={0.15} />
                    <circle cx={x(i)} cy={y(v)} r={narrow ? 5 : 7} fill={main.color} stroke="var(--card)" strokeWidth={2} />
                  </g>
                ) : (
                  <g key={i}>
                    <circle cx={x(i)} cy={y(v)} r={narrow ? 4 : 5.5} fill="var(--card)" stroke={main.color} strokeWidth={narrow ? 2 : 2.5} />
                    {/* On a computer every month carries its value; the last one is written at the end of the line. */}
                    {!narrow && (
                      <text x={x(i)} y={y(v) - 14} textAnchor="middle" fontSize={14} fontWeight={600} fill={INK} stroke="var(--card)" strokeWidth={4} paintOrder="stroke" className="tabular-nums">
                        {fmt(v)}
                      </text>
                    )}
                  </g>
                ),
              )}
              {!narrow &&
                last >= 0 &&
                ends.map((e, k) => (
                  <text key={k} x={x(n - 1) + 18} y={e.y + 5} fontSize={e.isMain ? 18 : 14} className="tabular-nums">
                    {e.isMain ? (
                      <tspan fontWeight={700} fill={INK}>
                        {fmt(e.value)}
                      </tspan>
                    ) : (
                      <tspan fill={MUTED}>
                        {fmt(e.value)} {e.name}
                      </tspan>
                    )}
                  </text>
                ))}
              {narrow && last >= 0 && (
                <text x={x(last)} y={y(main.values[last] as number) - 14} textAnchor="middle" fontSize={15} fontWeight={700} fill={INK} stroke="var(--card)" strokeWidth={4} paintOrder="stroke" className="tabular-nums">
                  {fmt(main.values[last] as number)}
                </text>
              )}
              <text x={L} y={bandT - 8} fontSize={13} fill={MUTED}>
                เปลี่ยนจากเดือนก่อน
              </text>
              <line x1={L} x2={L + iw} y1={base} y2={base} stroke={HAIR} />
              {steps.map((d, i) => {
                if (d === null)
                  return main.values[i] === null ? null : (
                    <text key={i} x={x(i)} y={base + 4} textAnchor="middle" fontSize={13} fill={MUTED}>
                      –
                    </text>
                  );
                const up = d >= 0;
                const h = Math.max(2, (Math.abs(d) / mx) * (BH / 2 - 14));
                // As wide as about a sixth of the month's space, 12 to 32px, so a few months do not leave hairlines in a wide card.
                const bw = Math.max(12, Math.min(32, cw / 6));
                return (
                  <g key={i}>
                    <rect x={x(i) - bw / 2} y={up ? base - h : base} width={bw} height={h} rx={3} fill={up ? UP : DOWN} />
                    <text x={x(i)} y={up ? base - h - 6 : base + h + 17} textAnchor="middle" fontSize={13.5} fill={MUTED} className="tabular-nums">
                      {signed(d)}
                    </text>
                  </g>
                );
              })}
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
                  className="outline-none focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
                  aria-label={`${l}: ${main.name} ${main.values[i] === null ? "ไม่มีคะแนน" : fmt(main.values[i] as number)}${compare.map((c) => `, ${c.name} ${c.values[i] === null ? "ไม่มีคะแนน" : fmt(c.values[i] as number)}`).join("")}`}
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
  headerRight,
  className,
}: {
  title: string;
  labels: string[];
  main: TrendSeries;
  compare?: TrendSeries[];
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
                  <span>{d === 0 ? "เท่าเดิม" : `${d > 0 ? "เพิ่มขึ้น" : "ลดลง"} ${fmt(Math.abs(d))} จากเดือนก่อน`}</span>
                </>
              )}
            </p>
          )}
        </div>
        {headerRight && <div className="w-full sm:ml-auto sm:w-auto">{headerRight}</div>}
      </div>
      <TrendChart labels={labels} main={main} compare={visible} label={`${title}: ${main.name} ${labels.map((l, i) => `${l} ${fmt(main.values[i] ?? null)}`).join(", ")}`} />
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5 text-sm text-muted-foreground">
        <span className="inline-flex min-h-8 items-center gap-1.5">
          <svg width="22" height="10" aria-hidden="true">
            <line x1="1" x2="21" y1="5" y2="5" stroke={main.color} strokeWidth="2.75" strokeLinecap="round" />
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
        <span className="inline-flex min-h-8 items-center gap-1">
          <Triangle up /> เพิ่มขึ้น <Triangle up={false} className="ml-1" /> ลดลง
        </span>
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
                    {x === null ? "–" : signed(x)}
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
