"use client";

import { useMemo, useState } from "react";

import { Card } from "@/components/ui/card";

import { Dumbbell, type DumbbellRow } from "./detail-report-dumbbell";
import { TrendCard, type TrendSeries } from "./detail-report-trend";
import type { DetailOverview } from "./detail-report-types";
import { MIN_TEAM_SIZE } from "./exec-summary-rules";

/** The lines of the month chart: the company in a grey dashed reference line, then one blue or grey line per team, told apart by shade and dash. */
const TEAM_COLORS = ["var(--trend-1)", "var(--trend-2)", "var(--trend-3)"] as const;
const TEAM_DASH = [undefined, undefined, undefined, "2 4", "10 4", "2 4"] as const;

export function trendSeries(data: DetailOverview, teams: { department: string; values: (number | null)[] }[]): TrendSeries[] {
  return [
    { key: "co", name: "ทั้งบริษัท", values: data.history.company, color: "var(--trend-ref)", dash: "8 6" },
    ...teams.map((t, i) => ({ key: `t:${t.department}`, name: t.department.replace(/^แผนก/, ""), values: t.values, color: TEAM_COLORS[i % TEAM_COLORS.length]!, dash: TEAM_DASH[i % TEAM_DASH.length] })),
  ];
}

/**
 * Charts above the by-round table (mock-trend-chart-v3.html, mock-appraisal-compare.html): the month-by-month line with the up and
 * down bars under it, and any two rounds side by side as a dumbbell per team. Every chart draws at the width of its box, so none of
 * them scrolls sideways on a phone. Reads the same history as the table.
 */
export function MonthlyCharts({ data }: { data: DetailOverview }) {
  const h = data.history;
  const n = h.rounds.length;
  const labels = h.rounds.map((r) => r.label);
  const [a, setA] = useState(Math.max(0, n - 2));
  const [b, setB] = useState(Math.max(0, n - 1));
  const big = useMemo(() => new Set(data.teams.filter((t) => t.count >= MIN_TEAM_SIZE).map((t) => t.department)), [data.teams]);
  const teams = h.teams.filter((t) => big.has(t.department));
  const sizeOf = useMemo(() => new Map(data.teams.map((t) => [t.department, t.count])), [data.teams]);
  if (n < 2) return null;

  const rows: DumbbellRow[] = [
    { name: "ทั้งบริษัท", count: data.people.length, a: h.company[a] ?? null, b: h.company[b] ?? null },
    ...teams.map((t) => ({ name: t.department.replace(/^แผนก/, ""), count: sizeOf.get(t.department) ?? 0, a: t.values[a] ?? null, b: t.values[b] ?? null })),
    ...data.teams.filter((t) => t.count < MIN_TEAM_SIZE).map((t) => ({ name: t.department.replace(/^แผนก/, ""), count: t.count, a: null, b: null })),
  ];
  const series = trendSeries(data, teams);

  return (
    <div className="space-y-4 print:hidden">
      <TrendCard
        title="แนวโน้มคะแนนรายเดือน"
        hint={`กราฟบนดูระดับคะแนนของแต่ละเดือน แถบล่างดูว่าขึ้นหรือลงจากเดือนก่อนเท่าไร · แสดงเฉพาะทีมที่มีตั้งแต่ ${MIN_TEAM_SIZE} คน`}
        labels={labels}
        series={series}
        focusKey="co"
        pickFocus
        toggle
        defaultOff={series.slice(4).map((s) => s.key)}
      />

      <Card className="gap-3 p-4">
        <h3 className="text-base font-semibold">เทียบ 2 รอบ แยกตามทีม</h3>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            จาก
            <RoundSelect value={a} onChange={setA} labels={labels} />
          </label>
          <label className="flex items-center gap-2">
            เป็น
            <RoundSelect value={b} onChange={setB} labels={labels} />
          </label>
        </div>
        <Dumbbell rows={rows} labelA={labels[a] ?? "รอบแรก"} labelB={labels[b] ?? "รอบหลัง"} />
      </Card>
    </div>
  );
}

function RoundSelect({ value, onChange, labels }: { value: number; onChange: (i: number) => void; labels: string[] }) {
  return (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-11 rounded-md border border-input bg-card px-3 text-sm md:h-9" aria-label="เลือกรอบ">
      {labels.map((l, i) => (
        <option key={`${l}-${i}`} value={i}>
          {l}
        </option>
      ))}
    </select>
  );
}
