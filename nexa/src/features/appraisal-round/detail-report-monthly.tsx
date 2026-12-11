"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

import { Card } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { Measured } from "./detail-report-charts";
import { CARD_TITLE } from "./detail-report-svg";
import { TrendCard, type TrendSeries } from "./detail-report-trend";
import type { DetailOverview } from "./detail-report-types";
import { bandOf, MIN_TEAM_SIZE, type BandTone } from "./exec-summary-rules";

type Scope = { kind: "co" } | { kind: "team"; id: string } | { kind: "person"; id: string };

const COMPANY_LINE = (values: (number | null)[], group: string): TrendSeries => ({ key: "co", name: `เฉลี่ย${group}`, values, color: "var(--trend-ref)", dash: "6 4" });

/** One control: whose scores the chart shows, found by typing a team or a nickname (teams of fewer than 3 people show no team score). */
function ScopePicker({ data, scope, onChange, group }: { data: DetailOverview; scope: Scope; onChange: (s: Scope) => void; group: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const teams = useMemo(() => data.teams.filter((t) => t.count >= MIN_TEAM_SIZE && data.history.teams.some((h) => h.department === t.department)), [data]);
  const term = q.trim().toLowerCase();
  const hit = (s: string) => !term || s.toLowerCase().includes(term);
  const shownTeams = teams.filter((t) => hit(t.department));
  const shownPeople = data.people.filter((p) => hit(p.name) || hit(p.department) || hit(p.code));
  const label =
    scope.kind === "co" ? group : scope.kind === "team" ? scope.id : (() => {
      const p = data.people.find((x) => x.employeeId === scope.id);
      return p ? `${p.name} · ${p.department}` : "เลือก";
    })();
  const pick = (s: Scope) => {
    onChange(s);
    setOpen(false);
    setQ("");
  };
  const Row = ({ on, onClick, title, sub }: { on: boolean; onClick: () => void; title: string; sub?: string }) => (
    <button type="button" role="option" aria-selected={on} onClick={onClick} className={cn("flex min-h-11 w-full items-center gap-2 rounded-md px-2.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-ring md:min-h-10", on ? "bg-accent font-semibold text-foreground" : "hover:bg-muted")}>
      <Check className={cn("size-4 shrink-0", on ? "text-primary" : "invisible")} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {sub && <span className="shrink-0 text-xs text-muted-foreground">{sub}</span>}
    </button>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="inline-flex min-h-11 w-full items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-sm sm:w-64 md:min-h-9" aria-label="เลือกว่าจะดูคะแนนของใคร">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(20rem,calc(100vw-2rem))] gap-0 p-0">
        <div className="relative border-b border-border p-2">
          <Search className="pointer-events-none absolute top-1/2 left-4.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            name="report-scope-search"
            autoComplete="off"
            spellCheck={false}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ค้นหาแผนกหรือชื่อเล่น…"
            aria-label="ค้นหาแผนกหรือชื่อเล่น"
            className="h-11 w-full rounded-md border border-input bg-background pr-3 pl-8 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 md:h-9 md:text-sm"
          />
        </div>
        <div role="listbox" aria-label="ดูคะแนนของ" className="max-h-80 overflow-y-auto overscroll-contain p-1.5">
          {hit(group) && <Row on={scope.kind === "co"} onClick={() => pick({ kind: "co" })} title={group} sub={`${data.people.length} คน`} />}
          {shownTeams.length > 0 && <p className="px-2.5 pt-2 pb-0.5 text-xs font-semibold text-muted-foreground">แผนก</p>}
          {shownTeams.map((t) => (
            <Row key={t.department} on={scope.kind === "team" && scope.id === t.department} onClick={() => pick({ kind: "team", id: t.department })} title={t.department} sub={`${t.count} คน`} />
          ))}
          {shownPeople.length > 0 && <p className="px-2.5 pt-2 pb-0.5 text-xs font-semibold text-muted-foreground">รายคน</p>}
          {shownPeople.map((p) => (
            <Row key={p.employeeId} on={scope.kind === "person" && scope.id === p.employeeId} onClick={() => pick({ kind: "person", id: p.employeeId })} title={p.name} sub={p.department} />
          ))}
          {!hit(group) && shownTeams.length === 0 && shownPeople.length === 0 && <p className="px-3 py-4 text-center text-sm text-muted-foreground">ไม่พบที่ค้นหา</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const BAND_COLOR: Record<BandTone, string> = { good: "var(--band-good-dot)", ok: "var(--band-ok-dot)", watch: "var(--band-watch-dot)" };
const BAND_WORD: Record<BandTone, string> = { good: "ดี", ok: "ปกติ", watch: "ควรดู" };
const BANDS: BandTone[] = ["good", "ok", "watch"];

/** How many people were ดี, ปกติ and ควรดู each month: three thin columns per month from zero, for the company or one team. */
function BandCountsCard({ labels, rows, scopeName }: { labels: string[]; rows: Record<BandTone, number>[]; scopeName: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ i: number; x: number; y: number; w: number } | null>(null);
  const n = labels.length;
  const lastRow = rows[n - 1];
  // ดี is solid, ปกติ is striped and ควรดู is dotted, so the three groups differ by shape as well as colour (colour-blind readers, black and white print).
  const uid = useId().replace(/:/g, "");
  const FILL: Record<BandTone, string> = { good: BAND_COLOR.good, ok: `url(#${uid}-ok)`, watch: `url(#${uid}-watch)` };
  const Swatch = ({ b }: { b: BandTone }) => (
    <svg width="12" height="12" aria-hidden="true" className="shrink-0">
      <rect width="12" height="12" rx="2" fill={FILL[b]} />
    </svg>
  );
  return (
    <Card className="gap-2 p-4 md:p-5 print:break-inside-avoid">
      <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
        <defs>
          <pattern id={`${uid}-ok`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill={BAND_COLOR.ok} />
            <rect width="2.4" height="6" fill="var(--card)" opacity="0.6" />
          </pattern>
          <pattern id={`${uid}-watch`} width="6" height="6" patternUnits="userSpaceOnUse">
            <rect width="6" height="6" fill={BAND_COLOR.watch} />
            <circle cx="3" cy="3" r="1.3" fill="var(--card)" opacity="0.75" />
          </pattern>
        </defs>
      </svg>
      <div>
        <h3 className={CARD_TITLE}>จำนวนคนตามระดับคะแนน</h3>
        {lastRow && (
          <p className="text-sm text-muted-foreground tabular-nums">
            {labels[n - 1]}: ดี {lastRow.good} คน · ปกติ {lastRow.ok} คน · ควรดู {lastRow.watch} คน ({scopeName})
          </p>
        )}
      </div>
      <div ref={box} className="relative">
        <Measured plain label="จำนวนคนตามระดับคะแนนรายเดือน" min={280}>
          {(W) => {
            const narrow = W < 560;
            const L = 34;
            const R = narrow ? 8 : 20;
            const T = 26;
            const PH = narrow ? 180 : 240;
            const iw = W - L - R;
            const cw = iw / n;
            const x = (i: number) => L + cw * (i + 0.5);
            const top = Math.max(2, ...rows.flatMap((r) => BANDS.map((b) => r[b])));
            const step = top > 8 ? Math.ceil(top / 4) : top > 4 ? 2 : 1;
            const max = Math.ceil(top / step) * step;
            const y = (v: number) => T + PH * (1 - v / max);
            const ticks: number[] = [];
            for (let v = 0; v <= max; v += step) ticks.push(v);
            // Columns as wide as the month's space allows (a third of it for the three), between 12 and 40px, with a 3px gap.
            // A year of months in a narrow card: thinner columns, the numbers only on the latest month (the rest are in the tooltip and the label) and every 2nd or 3rd month name.
            const tight = cw < 52;
            const gap = tight ? 2 : 3;
            const bw = Math.max(tight ? 7 : narrow ? 10 : 12, Math.min(40, (cw * 0.5 - 2 * gap) / 3));
            const shortLabels = narrow || tight;
            const every = Math.max(1, Math.ceil((shortLabels ? 34 : 58) / cw));
            return (
              <svg viewBox={`0 0 ${W} ${T + PH + 30}`} width={W} height={T + PH + 30} role="img" aria-label={`จำนวนคนตามระดับคะแนนรายเดือน ${scopeName}: ${labels.map((l, i) => `${l} ดี ${rows[i]?.good ?? 0} ปกติ ${rows[i]?.ok ?? 0} ควรดู ${rows[i]?.watch ?? 0} คน`).join(", ")}`} className="block max-w-full">
                {ticks.map((v) => (
                  <g key={v}>
                    <line x1={L} x2={L + iw} y1={y(v)} y2={y(v)} stroke="var(--chart-grid)" strokeDasharray={v === 0 ? undefined : "3 4"} />
                    <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={13} fill="var(--muted-foreground)" className="tabular-nums">
                      {v}
                    </text>
                  </g>
                ))}
                {rows.map((r, i) => {
                  const x0 = x(i) - (3 * bw + 2 * gap) / 2;
                  return (
                    <g key={i}>
                      {BANDS.map((b, k) => {
                        const c = r[b];
                        if (!c) return null;
                        const top2 = y(c);
                        const xx = x0 + k * (bw + gap);
                        return (
                          <g key={b}>
                            <path d={`M${xx},${y(0)}V${top2 + 3}Q${xx},${top2} ${xx + 3},${top2}H${xx + bw - 3}Q${xx + bw},${top2} ${xx + bw},${top2 + 3}V${y(0)}Z`} fill={FILL[b]} />
                            {(!tight || i === n - 1) && (
                              <text x={xx + bw / 2} y={top2 - 6} textAnchor="middle" fontSize={bw >= 18 ? 13 : 12} fontWeight={600} fill="var(--foreground)" className="tabular-nums">
                                {c}
                              </text>
                            )}
                          </g>
                        );
                      })}
                      {(n - 1 - i) % every === 0 && (
                        <text x={x(i)} y={T + PH + 22} textAnchor="middle" fontSize={14} fontWeight={i === n - 1 ? 700 : 400} fill={i === n - 1 ? "var(--foreground)" : "var(--muted-foreground)"}>
                          {shortLabels ? labels[i]!.replace(/ \d{2}$/, "") : labels[i]}
                        </text>
                      )}
                      <rect
                        x={L + cw * i}
                        y={T}
                        width={cw}
                        height={PH + 24}
                        fill="transparent"
                        aria-label={`${labels[i]}: ดี ${r.good} คน ปกติ ${r.ok} คน ควรดู ${r.watch} คน`}
                        onPointerMove={(e) => {
                          const b = box.current?.getBoundingClientRect();
                          if (b) setHover({ i, x: e.clientX - b.left, y: e.clientY - b.top, w: b.width });
                        }}
                        onPointerLeave={() => setHover(null)}
                      />
                    </g>
                  );
                })}
              </svg>
            );
          }}
        </Measured>
        {hover && rows[hover.i] && (
          <div
            // Fixed width (12rem), so the clamp below keeps it inside the chart exactly.
            className="pointer-events-none absolute z-10 w-48 max-w-full rounded-lg border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
            style={{ left: Math.max(0, Math.min(hover.x + 14, hover.w - 192)), top: Math.max(0, hover.y - 24) }}
          >
            <b className="mb-0.5 block text-base">{labels[hover.i]}</b>
            {BANDS.map((b) => (
              <div key={b} className="flex justify-between gap-4 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <i className="inline-block size-2 rounded-sm" style={{ background: BAND_COLOR[b] }} aria-hidden="true" />
                  {BAND_WORD[b]}
                </span>
                <b>{rows[hover.i]![b]} คน</b>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><Swatch b="good" />ดี 90 ขึ้นไป (แท่งทึบ)</span>
        <span className="inline-flex items-center gap-1.5"><Swatch b="ok" />ปกติ 80 ถึง 89 (แท่งเส้นเฉียง)</span>
        <span className="inline-flex items-center gap-1.5"><Swatch b="watch" />ควรดู ต่ำกว่า 80 (แท่งจุด)</span>
      </div>
      <details className="print:hidden">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm text-muted-foreground hover:text-primary md:min-h-8">ดูเป็นตาราง</summary>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[320px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="px-3 py-2 font-medium">เดือน</th>
                {BANDS.map((b) => (
                  <th key={b} className="px-3 py-2 text-right font-medium">
                    {BAND_WORD[b]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {labels.map((l, i) => (
                <tr key={l} className="border-t border-border">
                  <td className="px-3 py-2">{l}</td>
                  {BANDS.map((b) => (
                    <td key={b} className="px-3 py-2 text-right tabular-nums">
                      {rows[i]?.[b] ?? 0} คน
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}

/**
 * The month-by-month part of the overview (mock-score-trend-v7.html): the score line for the company, a team or one person, picked
 * with one searchable control, with the lines it is fairly compared to (a person against their team and the company, a team against
 * the company), and how many people were in each score band each month. Reads the history already cut to the chosen time range.
 */
/** `group` names the whole group the page shows: ทั้งบริษัท, or the departments the filter is set to. */
export function MonthlyCharts({ data, group = "ทั้งบริษัท" }: { data: DetailOverview; group?: string }) {
  const h = data.history;
  const labels = h.rounds.map((r) => r.label);
  const [scope, setScope] = useState<Scope>({ kind: "co" });
  const big = useMemo(() => new Set(data.teams.filter((t) => t.count >= MIN_TEAM_SIZE).map((t) => t.department)), [data.teams]);
  const byEmployee = useMemo(() => new Map(h.people.map((p) => [p.employeeId, p.values])), [h.people]);
  const teamValues = (dept: string) => h.teams.find((t) => t.department === dept)?.values ?? labels.map(() => null);
  // Dept filter can remove the picked team/person; fall back to the whole group so charts are not blank.
  useEffect(() => {
    if (scope.kind === "team" && !data.teams.some((t) => t.department === scope.id)) setScope({ kind: "co" });
    if (scope.kind === "person" && !data.people.some((p) => p.employeeId === scope.id)) setScope({ kind: "co" });
  }, [data.teams, data.people, scope]);
  if (labels.length < 2) return null;

  let main: TrendSeries;
  let compare: TrendSeries[] = [];
  // Each month counts everyone scored that month: this round's people and the people the history knows who are not in it.
  const everyone = [...data.people.map((p) => ({ department: p.department, values: byEmployee.get(p.employeeId) })), ...(h.others ?? [])];
  let inScope = everyone;
  if (scope.kind === "team") {
    main = { key: "main", name: scope.id, values: teamValues(scope.id), color: "var(--trend-1)" };
    compare = [COMPANY_LINE(h.company, group)];
    inScope = everyone.filter((p) => p.department === scope.id);
  } else if (scope.kind === "person") {
    const p = data.people.find((x) => x.employeeId === scope.id);
    main = { key: "main", name: p?.name ?? "คนที่เลือก", values: byEmployee.get(scope.id) ?? labels.map(() => null), color: "var(--trend-1)" };
    compare = [
      ...(p && big.has(p.department) ? [{ key: "team", name: `เฉลี่ย${p.department}`, values: teamValues(p.department), color: "var(--trend-2)" }] : []),
      COMPANY_LINE(h.company, group),
    ];
  } else {
    main = { key: "main", name: group, values: h.company, color: "var(--trend-1)" };
  }

  const rows = labels.map((_, i) => {
    const out: Record<BandTone, number> = { good: 0, ok: 0, watch: 0 };
    for (const p of scope.kind === "person" ? [] : inScope) {
      const v = p.values?.[i];
      if (v !== null && v !== undefined) out[bandOf(v)]++;
    }
    return out;
  });
  const scopeKey = scope.kind === "co" ? "co" : `${scope.kind}:${scope.id}`;

  return (
    // On a wide screen the line and the band counts sit side by side (as on the warehouse dashboard), so neither is stretched flat.
    <div className={cn("grid gap-4", scope.kind !== "person" && "xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]")}>
      <TrendCard
        key={scopeKey}
        title="แนวโน้มคะแนนรายเดือน"
        labels={labels}
        main={main}
        compare={compare}
        counts={scope.kind === "person" ? undefined : rows.map((r) => r.good + r.ok + r.watch)}
        headerRight={<ScopePicker data={data} scope={scope} onChange={setScope} group={group} />}
      />
      {scope.kind !== "person" && <BandCountsCard labels={labels} rows={rows} scopeName={scope.kind === "co" ? group : scope.id} />}
    </div>
  );
}
