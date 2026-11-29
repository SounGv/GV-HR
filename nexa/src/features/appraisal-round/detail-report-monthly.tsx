"use client";

import { useMemo, useState } from "react";

import { Card } from "@/components/ui/card";

import { Dumbbell, type DumbbellRow } from "./detail-report-dumbbell";
import { ColumnChart, Segmented, SmoothLine, Sparkline } from "./detail-report-svg";
import { Delta, fmt } from "./detail-report-tables";
import type { DetailOverview } from "./detail-report-types";
import { MIN_TEAM_SIZE } from "./exec-summary-rules";

/**
 * Charts above the by-round table (mock-appraisal-compare.html, tab เทียบรายรอบ): the company average by round (columns from 0, or a
 * zoomed line), any two rounds side by side as a dumbbell per team, and one small line per team. Every chart draws at the width of its
 * box, so none of them scrolls sideways on a phone. Reads the same history as the table.
 */
export function MonthlyCharts({ data }: { data: DetailOverview }) {
  const h = data.history;
  const n = h.rounds.length;
  const labels = h.rounds.map((r) => r.label);
  const [a, setA] = useState(Math.max(0, n - 2));
  const [b, setB] = useState(Math.max(0, n - 1));
  const [trend, setTrend] = useState<"bar" | "line">("bar");
  const big = useMemo(() => new Set(data.teams.filter((t) => t.count >= MIN_TEAM_SIZE).map((t) => t.department)), [data.teams]);
  const teams = h.teams.filter((t) => big.has(t.department));
  const sizeOf = useMemo(() => new Map(data.teams.map((t) => [t.department, t.count])), [data.teams]);
  if (n < 2) return null;

  const rows: DumbbellRow[] = [
    { name: "ทั้งบริษัท", count: data.people.length, a: h.company[a] ?? null, b: h.company[b] ?? null },
    ...teams.map((t) => ({ name: t.department.replace(/^แผนก/, ""), count: sizeOf.get(t.department) ?? 0, a: t.values[a] ?? null, b: t.values[b] ?? null })),
    ...data.teams.filter((t) => t.count < MIN_TEAM_SIZE).map((t) => ({ name: t.department.replace(/^แผนก/, ""), count: t.count, a: null, b: null })),
  ];

  const lowest = Math.min(100, ...teams.flatMap((t) => t.values.filter((v): v is number => v !== null)));
  const sharedLo = Math.max(0, Math.min(70, Math.floor(lowest / 10) * 10));
  const companyLabel = `ค่าเฉลี่ยบริษัทรายรอบ: ${labels.map((l, i) => `${l} ${fmt(h.company[i])}`).join(", ")}`;

  return (
    <div className="space-y-4 print:hidden">
      <Card className="gap-2 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">ค่าเฉลี่ยบริษัทรายรอบ</h3>
            <p className="text-xs text-muted-foreground">{trend === "bar" ? "แท่งเริ่มจาก 0 รอบล่าสุดเป็นสีฟ้า รอบก่อนหน้าเป็นสีเทา" : "เส้นซูมแกนให้เห็นการเปลี่ยนชัดขึ้น ดูป้าย ซูมแกน บนกราฟ"}</p>
          </div>
          <Segmented value={trend} onChange={setTrend} label="รูปแบบกราฟ" options={[{ value: "bar", label: "แท่ง" }, { value: "line", label: "เส้น (ซูมแกน)" }]} />
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-center">
          <div>{trend === "bar" ? <ColumnChart values={h.company} labels={labels} label={companyLabel} /> : <SmoothLine values={h.company} labels={labels} label={companyLabel} />}</div>
          <ul className="divide-y divide-border text-sm" aria-label="ค่าเฉลี่ยบริษัทแต่ละรอบ">
            {labels.map((l, i) => {
              const cur = h.company[i];
              const prev = i > 0 ? h.company[i - 1] : null;
              return (
                <li key={`${l}-${i}`} className="flex items-center justify-between gap-3 py-2">
                  <span>{l}</span>
                  <span className="flex items-baseline gap-2 tabular-nums">
                    <b className="text-base">{fmt(cur)}</b>
                    <Delta value={cur !== null && prev !== null ? Math.round((cur - prev) * 10) / 10 : null} />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="text-xs text-muted-foreground">พื้นหลังอ่อน: ดี 90 ขึ้นไป · ปกติ 80-89 (มีเส้นและคำกำกับในกราฟ) · ▲▼ ใต้รอบคือเปลี่ยนจากรอบก่อน · เอาเมาส์วางบนแท่งเพื่อดูค่าทุกรอบ</p>
      </Card>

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

      {teams.length > 0 && (
        <Card className="gap-3 p-4">
          <h3 className="text-base font-semibold">แนวโน้มแต่ละทีม</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {teams.map((t) => {
              const last = [...t.values].reverse().find((v) => v !== null) ?? null;
              const lastIdx = t.values.lastIndexOf(last);
              const before = lastIdx > 0 ? t.values.slice(0, lastIdx).reverse().find((v) => v !== null) ?? null : null;
              return (
                <div key={t.department} className="rounded-lg border border-border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <b className="block leading-snug">{t.department}</b>
                      <span className="text-xs text-muted-foreground">{sizeOf.get(t.department) ?? 0} คน</span>
                    </div>
                    <div className="text-right">
                      <b className="block text-2xl tabular-nums">{fmt(last)}%</b>
                      <Delta value={last !== null && before !== null ? Math.round((last - before) * 10) / 10 : null} className="text-xs" />
                    </div>
                  </div>
                  <Sparkline values={t.values} labels={labels} lo={sharedLo} label={`แนวโน้มของ ${t.department}`} />
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">เส้นบาง = 80 และ 90 · แกน {sharedLo} ถึง 100 เดียวกันทุกการ์ดเพื่อเทียบกันได้ · จุดสีฟ้าคือรอบล่าสุด · แสดงเฉพาะทีมที่มีตั้งแต่ {MIN_TEAM_SIZE} คน</p>
        </Card>
      )}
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
