"use client";

import { createContext, useContext, useState } from "react";
import { CircleDot, TriangleAlert } from "lucide-react";

import { StatusChip, type StatusTone } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { byAttention, DEFAULT_FLAG_LIMITS, flagsFor, isNormalChange, reliabilityOf, type Flag, type FlagLimits, type Reliability } from "./detail-report-flags-rules";
import { Delta, fmt } from "./detail-report-tables";
import { CARD_TITLE } from "./detail-report-svg";
import type { DetailOverview, DetailPerson } from "./detail-report-types";

/**
 * The "who to talk to first" list, the reliability mark and the "usual range" change of the evaluation report
 * (docs/mockups/appraisal-report-v3.html). Display only: nothing here recalculates or stores a score. The limits are HR's to set;
 * until they are agreed the report starts from the mock's values and HR can change them on the page (not saved yet).
 */

const LimitsContext = createContext<FlagLimits>(DEFAULT_FLAG_LIMITS);
export const FlagLimitsProvider = LimitsContext.Provider;
export const useFlagLimits = () => useContext(LimitsContext);

const RELIABILITY: Record<Reliability, { tone: StatusTone; label: string }> = {
  solid: { tone: "success", label: "เชื่อถือได้" },
  mixed: { tone: "warning", label: "ผู้ประเมินเห็นต่างกัน" },
  few: { tone: "warning", label: "ผู้ประเมินน้อย" },
  single: { tone: "danger", label: "ผู้ประเมินคนเดียว" },
  none: { tone: "neutral", label: "ไม่มีผู้ประเมิน" },
};

export function ReliabilityChip({ raters, range }: { raters: number; range: number | null }) {
  const limits = useFlagLimits();
  const r = RELIABILITY[reliabilityOf(raters, range, limits)];
  return <StatusChip tone={r.tone} label={r.label} />;
}

/** A change from last month: "ในช่วงปกติ" with the figure when it is within the limit, otherwise the usual rise or fall. */
export function UsualDelta({ value }: { value: number | null }) {
  const limits = useFlagLimits();
  if (value !== null && value !== 0 && isNormalChange(value, limits))
    return <StatusChip tone="neutral" icon={CircleDot} label={`ในช่วงปกติ (${value > 0 ? "+" : ""}${fmt(value)})`} />;
  return <Delta value={value} />;
}

/** The last scores as a small line, with the usual range of the latest step shaded. Its words are in the label for screen readers. */
export function Spark({ values }: { values: readonly (number | null)[] }) {
  const limits = useFlagLimits();
  const real = values.slice(-6);
  const nums = real.filter((v): v is number => v !== null);
  if (nums.length < 2) return <span className="text-muted-foreground">-</span>;
  const W = 84;
  const H = 26;
  const lo = Math.max(0, Math.min(...nums) - 5);
  const hi = Math.min(100, Math.max(...nums) + 5);
  const y = (v: number) => H - ((v - lo) / Math.max(1, hi - lo)) * H;
  const step = W / Math.max(1, real.length - 1);
  const pts = real.flatMap((v, i) => (v === null ? [] : [[i * step, y(v)] as const]));
  const last = pts[pts.length - 1];
  const prev = [...real].slice(0, -1).reverse().find((v): v is number => v !== null);
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`แนวโน้ม ${nums.map(fmt).join(" แล้วเป็น ")}`} className="text-primary">
      {prev !== undefined && <rect x={W - step} y={y(Math.min(hi, prev + limits.band))} width={step} height={Math.max(1, y(Math.max(lo, prev - limits.band)) - y(Math.min(hi, prev + limits.band)))} className="fill-muted" />}
      <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r={3} fill="currentColor" />
    </svg>
  );
}

export function flagWords(f: Flag, limits: FlagLimits): string {
  if (f.kind === "decline") return `ตกติดต่อกัน 3 เดือน รวมลง ${fmt(f.value)} จุด`;
  if (f.kind === "disagree") return `ผู้ประเมินให้คะแนนห่างกัน ${fmt(f.value)} จุด`;
  return `มีผู้ประเมิน ${f.value} คน น้อยกว่า ${limits.few}`;
}

/** The score of each round oldest first, the chosen round last (null where not scored), for one person. */
export function historyOf(data: DetailOverview, employeeId: string): (number | null)[] {
  return data.history.people.find((x) => x.employeeId === employeeId)?.values ?? [];
}

export function attentionRows(data: DetailOverview, limits: FlagLimits) {
  return data.people
    .map((p) => ({ p, name: p.name, score: p.total, flags: flagsFor(historyOf(data, p.employeeId), p.raters, p.raterRange, limits) }))
    .filter((r) => r.flags.length > 0)
    .sort(byAttention);
}

const LIMIT_FIELDS: { key: keyof FlagLimits; label: string; unit: string }[] = [
  { key: "drop", label: "ตกติดต่อกัน 3 เดือน รวมตั้งแต่", unit: "จุด" },
  { key: "gap", label: "ผู้ประเมินให้คะแนนห่างกันเกิน", unit: "จุด" },
  { key: "few", label: "ผู้ประเมินน้อยกว่า", unit: "คน" },
  { key: "band", label: "ขยับไม่เกิน ± ถือว่าปกติ", unit: "จุด" },
];

/** The data check bar and the list of people to talk to first, at the top of the overview. */
export function AttentionPanel({ data, onOpenPerson, onLimits }: { data: DetailOverview; onOpenPerson: (id: string) => void; onLimits: (l: FlagLimits) => void }) {
  const limits = useFlagLimits();
  const [all, setAll] = useState(false);
  const rows = attentionRows(data, limits);
  const shown = all ? rows : rows.slice(0, 5);
  const weak = data.people.filter((p) => reliabilityOf(p.raters, p.raterRange, limits) !== "solid").length;
  const normal = data.people.filter((p) => isNormalChange(p.delta, limits)).length;
  return (
    <Card className="gap-3 p-4 print:break-inside-avoid">
      <h3 className={CARD_TITLE}>ควรคุยกับใครก่อน</h3>
      <details className="print:hidden">
        <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border px-3 text-sm font-medium md:min-h-9">ปรับเกณฑ์</summary>
        <div className="mt-2 max-w-md space-y-2 rounded-md border border-border bg-surface-muted p-3">
            <p className="text-xs text-muted-foreground">ค่าเริ่มต้นมาจากตัวอย่างที่เสนอ ยังไม่ได้ให้ HR ยืนยัน เปลี่ยนแล้วใช้ได้เฉพาะตอนเปิดหน้านี้ ยังไม่ถูกบันทึก</p>
            {LIMIT_FIELDS.map((f) => (
              <label key={f.key} className="flex items-center justify-between gap-2 text-sm">
                <span>{f.label}</span>
                <span className="flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    max={99}
                    inputMode="numeric"
                    value={limits[f.key]}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 1 && v <= 99) onLimits({ ...limits, [f.key]: v });
                    }}
                    className="h-11 w-16 rounded-md border border-border-interactive bg-background px-2 text-center tabular-nums md:h-9"
                  />
                  {f.unit}
                </span>
              </label>
            ))}
            <Button variant="outline" className="h-11 w-full md:h-9" onClick={() => onLimits(DEFAULT_FLAG_LIMITS)}>
              กลับเป็นค่าเริ่มต้น
            </Button>
        </div>
      </details>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground" role="status">
        <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
        ตรวจข้อมูลก่อนอ่าน: {weak === 0 ? "ผู้ประเมินครบและเห็นตรงกันทุกคน" : `${weak} จาก ${data.people.length} คนมีผู้ประเมินน้อยหรือเห็นต่างกัน ใช้คะแนนของคนกลุ่มนี้ตัดสินเดี่ยวๆ ไม่ได้`} · {normal} คนขยับในช่วงปกติ
      </p>
      {rows.length === 0 ? (
        <p className="text-sm">ไม่มีใครเข้าเกณฑ์ในรอบนี้</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {shown.map((r) => (
            <li key={r.p.participantId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {r.p.name} <span className="text-sm font-normal text-muted-foreground">{r.p.department} · {fmt(r.p.total)}%</span>
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {r.flags.map((f) => (
                    <StatusChip key={f.kind} tone={f.kind === "decline" ? "danger" : "warning"} label={flagWords(f, limits)} />
                  ))}
                </div>
              </div>
              <Button variant="outline" className="h-11 md:h-9" onClick={() => onOpenPerson(r.p.participantId)}>
                ดูที่มาและเตรียมคุย
              </Button>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 5 && (
        <Button variant="ghost" className="h-11 self-start md:h-9" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? "แสดงน้อยลง" : `ดูทั้ง ${rows.length} คน`}
        </Button>
      )}
      <p className={cn("text-xs text-muted-foreground")}>เหตุผลมี 3 แบบ: คะแนนตกติดต่อกัน · ผู้ประเมินให้คะแนนห่างกันมาก · ผู้ประเมินน้อย เรียงตามจำนวนเหตุผลก่อน แล้วคะแนนต่ำก่อน</p>
    </Card>
  );
}

/** Used by the person page: the same reasons as the list, for one person. */
export function personReasons(data: DetailPerson, history: readonly (number | null)[], limits: FlagLimits): string[] {
  return flagsFor(history, data.raters, data.raterRange, limits).map((f) => flagWords(f, limits));
}
