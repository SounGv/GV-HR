"use client";

import { useEffect, useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { Measured } from "./detail-report-charts";
import { COMPARE_PER_PAGE, changeWords, groupRows, pageOf, personRows, sortRows, summarize, type CompareRow, type CompareSort, type CompareView } from "./detail-report-compare-rules";
import { Dumbbell } from "./detail-report-dumbbell";
import { CARD_NOTE, CARD_TITLE, Segmented } from "./detail-report-svg";
import { Delta, fmt } from "./detail-report-tables";
import type { DetailOverview } from "./detail-report-types";

/**
 * The "เทียบ" tab (mock-report-desktop-v7.html): everyone's score in the first month of the time range against the last month.
 * Per person, one vertical bar from 0 for the last month with a thick tick at the first month; per department or position, the
 * same two rounds as the dumbbell of the department tab. Reads the report's own history, so no number is recalculated.
 */

const SORTS: { value: CompareSort; label: string }[] = [
  { value: "drop", label: "ลดลงมากสุดก่อน" },
  { value: "rise", label: "เพิ่มขึ้นมากสุดก่อน" },
  { value: "now", label: "คะแนนล่าสุดต่ำก่อน" },
  { value: "name", label: "ตามชื่อ" },
];

const BAR_FILL = { down: "var(--destructive)", up: "var(--success)", same: "var(--muted-foreground)" } as const;
const kindOf = (d: number) => (d < 0 ? "down" : d > 0 ? "up" : "same");

function Stat({ title, value, note, tone }: { title: string; value: string; note?: string; tone?: "down" | "up" }) {
  return (
    <Card className="gap-0.5 p-4">
      <p className="text-sm text-muted-foreground">{title}</p>
      <p className={cn("text-3xl leading-snug font-bold tabular-nums", tone === "down" && "text-destructive", tone === "up" && "text-success")}>{value}</p>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
    </Card>
  );
}

/** A name that fits its slot: cut with … when too long, the full name stays in the title of the bar. */
const fit = (s: string, chars: number) => (s.length > chars ? `${s.slice(0, Math.max(1, chars - 1))}…` : s);

function PersonBars({ rows, firstLabel, lastLabel, onPick }: { rows: CompareRow[]; firstLabel: string; lastLabel: string; onPick: (id: string) => void }) {
  return (
    <Measured plain label={`คะแนน ${firstLabel} เทียบ ${lastLabel} ของแต่ละคน`} min={320}>
      {(W) => {
        const L = 34;
        const R = 12;
        const T = 28;
        const PH = W < 560 ? 200 : 240;
        const B = 56;
        const H = T + PH + B;
        const slot = (W - L - R) / Math.max(rows.length, 1);
        const bw = Math.min(36, slot * 0.7);
        // The score sits inside the top of the bar in white when the bar is wide and tall enough, else just above it.
        const inside = bw >= 32;
        const chars = Math.max(2, Math.floor(slot / 9));
        const y = (v: number) => T + PH * (1 - Math.min(Math.max(v, 0), 100) / 100);
        return (
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W }} role="img" aria-label={`คะแนน ${firstLabel} เทียบ ${lastLabel} ของแต่ละคน แท่งคือ ${lastLabel} ขีดหนาคือ ${firstLabel}`}>
            {[0, 50, 100].map((t) => (
              <g key={t}>
                <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" />
                <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--muted-foreground)">
                  {t}
                </text>
              </g>
            ))}
            {rows.map((r, i) => {
              const cx = L + slot * i + slot / 2;
              const k = kindOf(r.delta);
              const within = inside && y(0) - y(r.last) >= 28;
              const go = () => onPick(r.id);
              return (
                <g
                  key={r.id}
                  role="button"
                  tabIndex={0}
                  onClick={go}
                  onKeyDown={(e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), go())}
                  aria-label={`${r.name} ${firstLabel} ${fmt(r.first)} เป็น ${lastLabel} ${fmt(r.last)} ${changeWords(r.delta)}`}
                  className="cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                >
                  <title>{`${r.name}: ${firstLabel} ${fmt(r.first)} เป็น ${lastLabel} ${fmt(r.last)} (${changeWords(r.delta)})`}</title>
                  <rect x={cx - slot / 2} y={T} width={slot} height={PH + B} fill="transparent" />
                  <rect x={cx - bw / 2} y={y(r.last)} width={bw} height={y(0) - y(r.last)} rx={3} fill={BAR_FILL[k]} />
                  <line x1={cx - bw / 2 - 3} x2={cx + bw / 2 + 3} y1={y(r.first)} y2={y(r.first)} stroke="var(--card)" strokeWidth={7} />
                  <line x1={cx - bw / 2 - 3} x2={cx + bw / 2 + 3} y1={y(r.first)} y2={y(r.first)} stroke="var(--foreground)" strokeWidth={3} />
                  <text
                    x={cx}
                    y={within ? y(r.last) + 18 : Math.min(y(r.last), y(r.first)) - 8}
                    textAnchor="middle"
                    fontSize={13}
                    fontWeight={700}
                    fill={within ? "var(--card)" : "var(--foreground)"}
                    stroke={within ? undefined : "var(--card)"}
                    strokeWidth={within ? 0 : 3}
                    paintOrder="stroke"
                  >
                    {fmt(r.last)}
                  </text>
                  <text x={cx} y={T + PH + 18} textAnchor="middle" fontSize={13} fill="var(--foreground)">
                    {fit(r.name, chars)}
                  </text>
                  {r.delta !== 0 && (
                    <text x={cx} y={T + PH + 36} textAnchor="middle" fontSize={12} fill="var(--muted-foreground)">
                      <tspan fill={r.delta > 0 ? "var(--success)" : "var(--destructive)"}>{r.delta > 0 ? "▲" : "▼"}</tspan> {fmt(Math.abs(r.delta))}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        );
      }}
    </Measured>
  );
}

function Key({ firstLabel, lastLabel }: { firstLabel: string; lastLabel: string }) {
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3.5 w-3 rounded-sm bg-destructive" aria-hidden="true" />
        ลดลง
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3.5 w-3 rounded-sm bg-success" aria-hidden="true" />
        เพิ่มขึ้น
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-3.5 w-3 rounded-sm bg-muted-foreground" aria-hidden="true" />
        เท่าเดิม
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-1 w-5 rounded-full bg-foreground" aria-hidden="true" />
        ขีดหนาคือ {firstLabel}
      </span>
      <span>แท่งคือ {lastLabel} เริ่มนับจาก 0</span>
    </p>
  );
}

export function CompareTab({ data, group, onOpenPerson }: { data: DetailOverview; group: string; onOpenPerson: (id: string) => void }) {
  const [view, setView] = useState<CompareView>("people");
  const [sort, setSort] = useState<CompareSort>("drop");
  const [page, setPage] = useState(0);
  // 20 bars at a time on a wide screen, 8 on a phone so each bar and name stays readable.
  const [per, setPer] = useState(COMPARE_PER_PAGE);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const read = () => setPer(mq.matches ? 8 : COMPARE_PER_PAGE);
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);

  const rounds = data.history.rounds;
  const firstLabel = rounds[0]?.label ?? "";
  const lastLabel = rounds[rounds.length - 1]?.label ?? "";
  const people = useMemo(() => personRows(data), [data]);
  const byDepartment = useMemo(() => groupRows(data, "department"), [data]);
  const byPosition = useMemo(() => groupRows(data, "position"), [data]);

  if (rounds.length < 2) {
    return (
      <Card className="gap-1 p-6">
        <h3 className={CARD_TITLE}>เลือกช่วงเวลาตั้งแต่ 2 เดือนขึ้นไป</h3>
        <p className={CARD_NOTE}>แท็บนี้เทียบเดือนแรกกับเดือนสุดท้ายของช่วงเวลา กดช่อง ช่วงเวลา ด้านบนแล้วเลือกเดือนเริ่มและเดือนสุดท้าย เช่น 3 เดือนล่าสุด</p>
      </Card>
    );
  }

  const sum = summarize(people.rows);
  const sorted = sortRows(people.rows, sort);
  const paged = pageOf(sorted, page, per);
  const groups = view === "departments" ? byDepartment : byPosition;
  const groupRowsSorted = sortRows(groups.rows, "drop");

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat title={`ลดลงจาก ${firstLabel} เป็น ${lastLabel}`} value={`${sum.down} คน`} note={`จาก ${sum.total} คนที่มีคะแนนทั้งสองเดือน (${group})`} tone={sum.down > 0 ? "down" : undefined} />
        <Stat title="เพิ่มขึ้น" value={`${sum.up} คน`} note={sum.same > 0 ? `เท่าเดิม ${sum.same} คน` : undefined} tone={sum.up > 0 ? "up" : undefined} />
        <Stat title="ลดลงมากสุด" value={sum.worst ? changeWords(sum.worst.delta) : "ไม่มี"} note={sum.worst ? `${sum.worst.name} ${fmt(sum.worst.first)} เป็น ${fmt(sum.worst.last)}` : "ไม่มีใครที่คะแนนลดลง"} tone={sum.worst ? "down" : undefined} />
      </div>

      <Card className="gap-3 p-4 md:p-5 print:break-inside-avoid">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div>
            <h3 className={CARD_TITLE}>
              {firstLabel} เทียบ {lastLabel}
            </h3>
            <p className={CARD_NOTE}>
              {view === "people" ? "คะแนนของแต่ละคน กดแท่งเพื่อดูรายละเอียด" : view === "departments" ? "คะแนนเฉลี่ยแต่ละแผนก" : "คะแนนเฉลี่ยแต่ละตำแหน่ง"}
              {people.missing > 0 && ` ไม่รวม ${people.missing} คนที่ไม่มีคะแนนในเดือนแรกหรือเดือนสุดท้าย`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Segmented
              value={view}
              onChange={(v) => {
                setView(v);
                setPage(0);
              }}
              label="ดูตาม"
              options={[
                { value: "people", label: "รายคน" },
                { value: "departments", label: "แผนก" },
                { value: "positions", label: "ตำแหน่ง" },
              ]}
            />
          </div>
        </div>

        {view === "people" ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
              <Segmented
                value={sort}
                onChange={(v) => {
                  setSort(v);
                  setPage(0);
                }}
                label="เรียงตาม"
                options={SORTS}
              />
              {paged.pages > 1 && (
                <div className="flex items-center gap-1.5">
                  <Button type="button" variant="outline" size="icon" disabled={paged.page === 0} onClick={() => setPage(paged.page - 1)} aria-label="หน้าก่อน">
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </Button>
                  <span className="px-1 text-sm whitespace-nowrap text-muted-foreground tabular-nums">
                    แสดง {paged.page * per + 1}-{paged.page * per + paged.slice.length} จาก {sorted.length} คน หน้า {paged.page + 1} จาก {paged.pages}
                  </span>
                  <Button type="button" variant="outline" size="icon" disabled={paged.page >= paged.pages - 1} onClick={() => setPage(paged.page + 1)} aria-label="หน้าถัดไป">
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
            {sorted.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">ไม่มีใครที่มีคะแนนทั้งเดือนแรกและเดือนสุดท้าย</p>
            ) : (
              <>
                <PersonBars rows={paged.slice} firstLabel={firstLabel} lastLabel={lastLabel} onPick={onOpenPerson} />
                <Key firstLabel={firstLabel} lastLabel={lastLabel} />
              </>
            )}
          </>
        ) : groupRowsSorted.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">ไม่มีกลุ่มที่มีตั้งแต่ 3 คนและมีคะแนนทั้งสองเดือน</p>
        ) : (
          <Dumbbell rows={groupRowsSorted.map((r) => ({ name: r.name, count: r.count, a: r.first, b: r.last }))} labelA={firstLabel} labelB={lastLabel} />
        )}
        {view !== "people" && groups.small.length > 0 && (
          <p className="text-sm text-muted-foreground">
            ไม่แสดงคะแนนกลุ่มที่มีไม่ถึง 3 คน: {groups.small.map((s) => `${s.name} (${s.count} คน)`).join(" ")} เพื่อไม่ให้เดาคะแนนรายคนได้
          </p>
        )}

        <details className="print:hidden">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium md:min-h-0">ดูเป็นตาราง</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">{view === "people" ? "ชื่อ" : view === "departments" ? "แผนก" : "ตำแหน่ง"}</th>
                  <th className="py-2 pr-3 font-medium">{view === "people" ? "แผนก" : "จำนวนคน"}</th>
                  <th className="py-2 pr-3 text-right font-medium">{firstLabel}</th>
                  <th className="py-2 pr-3 text-right font-medium">{lastLabel}</th>
                  <th className="py-2 font-medium">เปลี่ยน</th>
                </tr>
              </thead>
              <tbody>
                {(view === "people" ? sorted : groupRowsSorted).map((r) => (
                  <tr key={r.id} className="border-b border-border/60">
                    <td className="py-2 pr-3">{r.name}</td>
                    <td className="py-2 pr-3 text-muted-foreground">{r.sub}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmt(r.first)}%</td>
                    <td className="py-2 pr-3 text-right font-semibold tabular-nums">{fmt(r.last)}%</td>
                    <td className="py-2">
                      <Delta value={r.delta} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Card>
    </div>
  );
}
