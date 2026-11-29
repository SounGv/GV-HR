"use client";

import { useRef, useState, type KeyboardEvent } from "react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { Measured } from "./detail-report-charts";
import { Segmented } from "./detail-report-svg";
import { Delta, fmt } from "./detail-report-tables";
import { axisLow, stepIsUp, stepScale, stepsOf } from "./detail-report-trend-rules";

/**
 * The month-by-month chart of the evaluation report (mock-trend-chart-v3.html). Top: a score line per series over pale zones (ดี 90+,
 * ปกติ 80-89, ควรดู below 80), month lanes with the chosen month marked on top, a tint under the line in focus and a ▲/▼ chip on each of
 * its steps. Bottom, in the same columns: an up or down bar for how far the focused series moved from the month before. It measures its
 * box and draws at that width, so nothing scrolls sideways on a phone. Display only: every number is a score already calculated.
 */

export interface TrendSeries {
  key: string;
  name: string;
  values: (number | null)[];
  /** A CSS colour (use the --trend-* tokens so dark mode has its own steps). */
  color: string;
  dash?: string;
}

const TEXT = "var(--foreground)";
const MUTED = "var(--muted-foreground)";
const EDGE = "var(--border)";
const UP = "var(--status-normal-dot)";
const DOWN = "var(--status-absent-dot)";
const ZONE = { good: "var(--status-normal-dot)", ok: "var(--status-late-dot)", watch: "var(--status-absent-dot)" } as const;
const WORD_FG = { good: "var(--status-normal-fg)", ok: "var(--status-late-fg)", watch: "var(--status-absent-fg)" } as const;
const NARROW = 560;

/** A bar from the zero line: the end away from the line is rounded. */
function barPath(xc: number, w: number, base: number, h: number, up: boolean, r = 5): string {
  const x0 = xc - w / 2;
  const rr = Math.min(r, h / 2, w / 2);
  return up
    ? `M${x0},${base}V${base - h + rr}Q${x0},${base - h} ${x0 + rr},${base - h}H${x0 + w - rr}Q${x0 + w},${base - h} ${x0 + w},${base - h + rr}V${base}Z`
    : `M${x0},${base}V${base + h - rr}Q${x0},${base + h} ${x0 + rr},${base + h}H${x0 + w - rr}Q${x0 + w},${base + h} ${x0 + w},${base + h - rr}V${base}Z`;
}

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const shortMonth = (l: string) => l.replace(/ \d{2}$/, "");
const lastReal = (v: (number | null)[]) => v.reduce<number>((acc, x, i) => (x !== null ? i : acc), -1);

function press(fn: () => void) {
  return {
    role: "button" as const,
    tabIndex: 0,
    onClick: fn,
    onKeyDown: (e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), fn()),
  };
}

export function TrendChart({
  labels,
  series,
  focusKey,
  selected,
  onSelect,
  label,
}: {
  labels: string[];
  series: TrendSeries[];
  focusKey: string;
  selected: number;
  onSelect: (i: number) => void;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ i: number; x: number; y: number } | null>(null);
  const focus = series.find((s) => s.key === focusKey) ?? series[0];
  if (!focus || labels.length === 0) return null;
  const n = labels.length;

  return (
    <div ref={box} className="relative">
      <Measured plain label={label} min={280}>
        {(W) => {
          const narrow = W < NARROW;
          const L = narrow ? 30 : 40;
          const R = narrow ? 10 : 124;
          const T = 26;
          const ih1 = narrow ? 220 : 260;
          const gap = narrow ? 52 : 56;
          const ih2 = narrow ? 104 : 124;
          const iw = W - L - R;
          const colW = iw / n;
          const x = (i: number) => L + colW * (i + 0.5);
          const lo = axisLow(series.map((s) => s.values));
          const y = (v: number) => T + ih1 * (1 - (Math.min(Math.max(v, lo), 100) - lo) / (100 - lo));
          const steps = stepsOf(focus.values);
          const maxAbs = stepScale(steps);
          const y2 = T + ih1 + gap + ih2 / 2;
          const s2 = (v: number) => (v / maxAbs) * (ih2 / 2 - 20);
          const bottom = T + ih1 + gap + ih2;
          const H = bottom + 8;
          const sel = Math.min(Math.max(selected, 0), n - 1);
          const fpts = focus.values.map((v, i) => (v === null ? null : { x: x(i), y: y(v), v, i })).filter((p): p is { x: number; y: number; v: number; i: number } => p !== null);
          const ticks: number[] = [];
          for (let v = lo; v <= 100; v += 5) ticks.push(v);
          const order = [...series.filter((s) => s.key !== focus.key), focus];
          const placed: number[] = [];
          const bw = Math.min(40, colW * 0.46);
          const showChips = colW >= 70;

          return (
            <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label} className="block max-w-full">
              {/* zones */}
              {([[90, 100, "good", 0.12], [80, 90, "ok", 0.16], [lo, 80, "watch", 0.1]] as const).map(([a, b, tone, op]) => {
                const a0 = Math.max(a, lo);
                return b > a0 ? <rect key={tone} x={L} y={y(b)} width={iw} height={y(a0) - y(b)} fill={ZONE[tone]} opacity={op} /> : null;
              })}
              {/* month lanes across both panels */}
              {labels.map((_, i) =>
                i === sel || i % 2 === 1 ? (
                  <rect key={i} x={L + colW * i} y={T} width={colW} height={bottom - T} fill={i === sel ? "color-mix(in srgb, var(--primary) 8%, transparent)" : "color-mix(in srgb, var(--foreground) 3.5%, transparent)"} />
                ) : null,
              )}
              <rect x={L + colW * sel} y={T - 6} width={colW} height={4} rx={2} fill="var(--primary)" />
              {/* grid and scale */}
              {ticks.map((v) => {
                const key = v === 80 || v === 90;
                return (
                  <g key={v}>
                    <line x1={L} x2={L + iw} y1={y(v)} y2={y(v)} stroke={EDGE} strokeOpacity={key ? 0.95 : 0.5} strokeDasharray={key ? undefined : "2 4"} />
                    <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={12} fill={MUTED}>
                      {v}
                    </text>
                  </g>
                );
              })}
              <text x={L + 8} y={y(Math.min(100, 95)) + 4} fontSize={12.5} fontWeight={700} fill={WORD_FG.good}>
                ดี
              </text>
              {lo < 90 && (
                <text x={L + 8} y={y(85) + 4} fontSize={12.5} fontWeight={700} fill={WORD_FG.ok}>
                  ปกติ
                </text>
              )}
              {lo < 80 && (
                <text x={L + 8} y={y((lo + 80) / 2) + 4} fontSize={12.5} fontWeight={700} fill={WORD_FG.watch}>
                  ควรดู
                </text>
              )}
              {labels.map((l, i) => (
                <text key={i} x={x(i)} y={T + ih1 + 20} textAnchor="middle" fontSize={narrow ? 11.5 : 13} fontWeight={i === sel ? 700 : 400} fill={i === sel ? "var(--primary)" : MUTED}>
                  {narrow ? shortMonth(l) : l}
                </text>
              ))}
              <text x={L + 6} y={T + ih1 + gap - 6} fontSize={12.5} fill={MUTED}>
                {focus.name}: เปลี่ยนจากเดือนก่อน
              </text>
              {/* tint and a offset under-stroke give the focused line some depth without any gradient */}
              {fpts.length > 1 && (
                <>
                  <path d={`M${fpts[0]!.x},${T + ih1}L${fpts.map((p) => `${p.x},${p.y}`).join("L")}L${fpts[fpts.length - 1]!.x},${T + ih1}Z`} fill={focus.color} fillOpacity={0.1} />
                  <polyline fill="none" stroke={focus.color} strokeOpacity={0.18} strokeWidth={7} strokeLinejoin="round" strokeLinecap="round" transform="translate(0 4)" points={fpts.map((p) => `${p.x},${p.y}`).join(" ")} />
                </>
              )}
              {/* lines, the focused one on top */}
              {order.map((se) => {
                const isF = se.key === focus.key;
                const pts = se.values.map((v, i) => (v === null ? null : { x: x(i), y: y(v), v, i })).filter((p): p is { x: number; y: number; v: number; i: number } => p !== null);
                const lp = pts[pts.length - 1];
                let ly = lp ? lp.y + 4 : 0;
                if (lp && !isF && !narrow) {
                  for (const q of placed) if (Math.abs(q - ly) < 15) ly = q + (ly >= q ? 15 : -15);
                  placed.push(ly);
                }
                return (
                  <g key={se.key}>
                    {pts.length > 1 && <polyline fill="none" stroke={se.color} strokeWidth={isF ? 4 : 3} strokeDasharray={se.dash} strokeLinejoin="round" strokeLinecap="round" points={pts.map((p) => `${p.x},${p.y}`).join(" ")} />}
                    {pts.map((p) => (
                      <g key={p.i}>
                        {isF && p.i === sel && <circle cx={p.x} cy={p.y} r={12} fill="none" stroke={se.color} strokeOpacity={0.5} strokeWidth={2} />}
                        <circle cx={p.x} cy={p.y} r={isF ? (p.i === sel ? 8 : 6.5) : 5.5} fill={se.color} stroke="var(--card)" strokeWidth={2.5} />
                        {isF && (
                          <text x={p.x} y={p.y - (p.i === sel ? 18 : 14)} textAnchor="middle" fontSize={p.i === sel ? 14 : 12.5} fontWeight={700} fill={TEXT} stroke="var(--card)" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">
                            {num(p.v)}
                          </text>
                        )}
                      </g>
                    ))}
                    {!isF && lp && !narrow && (
                      <text x={lp.x + 14} y={ly} fontSize={13} fill={TEXT} stroke="var(--card)" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">
                        <tspan fontWeight={700}>{num(lp.v)}</tspan> <tspan fill={MUTED}>{se.name}</tspan>
                      </text>
                    )}
                  </g>
                );
              })}
              {/* a chip with the size of each step on the focused line (only when the lanes are wide enough) */}
              {showChips &&
                fpts.slice(1).map((p, k) => {
                  const q = fpts[k]!;
                  const d = steps[p.i];
                  if (d === null || d === undefined) return null;
                  const up = stepIsUp(d);
                  const cx = (q.x + p.x) / 2 - colW * 0.12;
                  const cy = (q.y + p.y) / 2 + (up ? -26 : 26);
                  return (
                    <g key={p.i}>
                      <rect x={cx - 29} y={cy - 11} width={58} height={22} rx={11} fill="var(--card)" stroke={up ? UP : DOWN} strokeWidth={1.5} />
                      <text x={cx} y={cy + 4.5} textAnchor="middle" fontSize={12.5} fontWeight={700} fill={TEXT}>
                        {up ? "▲" : "▼"} {num(Math.abs(d))}
                      </text>
                    </g>
                  );
                })}
              {/* the up and down bars */}
              <line x1={L} x2={L + iw} y1={y2} y2={y2} stroke={EDGE} />
              {steps.map((d, i) => {
                if (d === null) return null;
                const up = stepIsUp(d);
                const h = Math.max(3, Math.abs(s2(d)));
                const text = colW >= 90 ? `${up ? "▲ เพิ่ม" : "▼ ลด"} ${num(Math.abs(d))}` : `${up ? "▲" : "▼"} ${num(Math.abs(d))}`;
                return (
                  <g key={i}>
                    <path d={barPath(x(i), bw, y2, h, up)} fill={up ? UP : DOWN} />
                    <text x={x(i)} y={up ? y2 - h - 7 : y2 + h + 16} textAnchor="middle" fontSize={12.5} fontWeight={700} fill={TEXT}>
                      {text}
                    </text>
                  </g>
                );
              })}
              {steps[0] === null && (
                <text x={x(0)} y={y2 + 4} textAnchor="middle" fontSize={12} fill={MUTED}>
                  เดือนแรก
                </text>
              )}
              {/* a lane is a button: it picks the month, and the pointer shows every value */}
              {labels.map((l, i) => (
                <rect
                  key={i}
                  x={L + colW * i}
                  y={T}
                  width={colW}
                  height={bottom - T}
                  fill="transparent"
                  className="cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
                  aria-label={`${l}: ${series.map((s) => `${s.name} ${s.values[i] === null ? "ไม่มีคะแนน" : num(s.values[i] as number)}`).join(", ")}`}
                  {...press(() => onSelect(i))}
                  onPointerMove={(e) => {
                    const b = box.current?.getBoundingClientRect();
                    if (b) setTip({ i, x: e.clientX - b.left, y: e.clientY - b.top });
                  }}
                  onPointerLeave={() => setTip(null)}
                  onBlur={() => setTip(null)}
                />
              ))}
            </svg>
          );
        }}
      </Measured>
      {tip && (
        <div
          className="pointer-events-none absolute z-10 min-w-48 rounded-lg border border-border bg-popover p-2.5 text-sm text-popover-foreground shadow-md"
          style={{ left: Math.max(0, Math.min(tip.x + 14, (box.current?.clientWidth ?? 300) - 210)), top: Math.max(0, tip.y - 30) }}
        >
          <b className="mb-1 block">{labels[tip.i]}</b>
          {series.map((s) => {
            const v = s.values[tip.i] ?? null;
            const d = stepsOf(s.values)[tip.i] ?? null;
            return (
              <div key={s.key} className="flex justify-between gap-4 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block size-2.5 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                  {s.name}
                </span>
                <span>
                  <b>{v === null ? "-" : num(v)}</b>
                  {d !== null && d !== 0 && (
                    <span className="ml-1.5 text-xs text-muted-foreground">
                      {d > 0 ? "▲" : "▼"} {num(Math.abs(d))}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * The card around the chart: a headline for the chosen month, the teams to look at (`pickFocus`), which lines to draw (`toggle`),
 * a table twin and the key. Used for the company and the teams, for one team's people and for one person's own history.
 */
export function TrendCard({
  title,
  hint,
  labels,
  series,
  focusKey,
  pickFocus = false,
  toggle = false,
  defaultOff = [],
  className,
}: {
  title: string;
  hint?: string;
  labels: string[];
  series: TrendSeries[];
  focusKey: string;
  pickFocus?: boolean;
  toggle?: boolean;
  /** Lines hidden at first (a chart with many teams starts with the first few). */
  defaultOff?: string[];
  className?: string;
}) {
  const [focusPick, setFocusPick] = useState(focusKey);
  const [off, setOff] = useState<string[]>(defaultOff);
  const [table, setTable] = useState(false);
  const focus = series.find((s) => s.key === focusPick) ?? series[0];
  const [selPick, setSelPick] = useState<number | null>(null);
  if (!focus) return null;
  const visible = series.filter((s) => s.key === focus.key || !off.includes(s.key));
  const lastI = Math.max(0, lastReal(focus.values));
  const sel = Math.min(selPick ?? lastI, labels.length - 1);
  const v = focus.values[sel] ?? null;
  const d = stepsOf(focus.values)[sel] ?? null;
  const lowest = axisLow(visible.map((s) => s.values));

  return (
    <Card className={cn("gap-3 p-4 print:break-inside-avoid", className)}>
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {pickFocus && series.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-sm print:hidden">
          <span className="text-muted-foreground">ดูการขึ้นลงของ</span>
          <Segmented value={focus.key} onChange={setFocusPick} label="เลือกว่าจะดูการขึ้นลงของใคร" options={series.map((s) => ({ value: s.key, label: s.name }))} />
        </div>
      )}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
        <span className="text-4xl leading-tight font-bold tabular-nums">{fmt(v)}%</span>
        <Delta value={d} className="text-sm" />
        <span className="text-sm text-muted-foreground">
          {focus.name} · {labels[sel]}
          {d !== null && sel > 0 ? ` เทียบกับเดือนก่อน` : ""}
        </span>
      </div>
      {toggle && series.length > 1 && (
        <div className="flex flex-wrap gap-2 print:hidden" role="group" aria-label="เลือกเส้นที่แสดง">
          {series.map((s) => {
            const on = s.key === focus.key || !off.includes(s.key);
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={on}
                onClick={() => s.key !== focus.key && setOff(on ? [...off, s.key] : off.filter((k) => k !== s.key))}
                className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-sm md:min-h-9", !on && "opacity-45")}
              >
                <i className="inline-block h-1 w-4 rounded-sm" style={{ background: s.dash ? `repeating-linear-gradient(90deg, ${s.color} 0 6px, transparent 6px 9px)` : s.color }} aria-hidden="true" />
                {s.name}
              </button>
            );
          })}
        </div>
      )}
      <TrendChart labels={labels} series={visible} focusKey={focus.key} selected={sel} onSelect={setSelPick} label={`${title}: ${focus.name} ${labels.map((l, i) => `${l} ${fmt(focus.values[i] ?? null)}`).join(", ")}`} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>ดี 90 ขึ้นไป · ปกติ 80 ถึง 89{lowest < 80 ? " · ควรดู ต่ำกว่า 80" : ""}</span>
        <span>▲ เพิ่มขึ้น · ▼ ลดลง</span>
        <span>แถบสีฟ้าคือเดือนที่เลือก กดที่เดือนเพื่อเปลี่ยน</span>
        <button type="button" onClick={() => setTable((t) => !t)} className="ml-auto min-h-11 text-sm text-primary md:min-h-8 print:hidden">
          {table ? "ซ่อนตาราง" : "ดูเป็นตาราง"}
        </button>
      </div>
      {table && (
        <div className="relative overflow-x-auto rounded-lg border border-border print:hidden">
          <table className="w-full min-w-[420px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="px-3 py-2 font-medium" />
                {labels.map((l) => (
                  <th key={l} className="px-3 py-2 text-right font-medium">
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series.map((s) => (
                <tr key={s.key} className="border-t border-border">
                  <td className="px-3 py-2">{s.name}</td>
                  {s.values.map((x, i) => (
                    <td key={i} className="px-3 py-2 text-right tabular-nums">
                      {fmt(x)}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="border-t border-border">
                <td className="px-3 py-2 font-medium">{focus.name} เปลี่ยนจากเดือนก่อน</td>
                {stepsOf(focus.values).map((x, i) => (
                  <td key={i} className="px-3 py-2 text-right tabular-nums">
                    {x === null ? "-" : `${x >= 0 ? "▲" : "▼"} ${num(Math.abs(x))}`}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
