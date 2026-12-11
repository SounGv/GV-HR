"use client";

import { AlertTriangle, CheckCircle2, ChevronRight, Star } from "lucide-react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { Delta, fmt } from "./detail-report-tables";
import { bandOf, type BandTone, type ExecHeadline } from "./exec-summary-rules";
import { roundHealth } from "./detail-report-rules";
import { CARD_NOTE, CARD_TITLE, toneFill } from "./detail-report-svg";
import type { DetailOverview } from "./detail-report-types";

/**
 * The two top blocks of the overview tab (mock-appraisal-report-v2.html): one card with the company score as a big number, how it moved,
 * where it sits on the zones of the score scale and three small facts (who is under 80, who got 100, how many sheets are in); and
 * the spread of people over the score ranges as horizontal bars grouped by ดี, ปกติ and ควรดู, each row with its own count.
 * Display only: every number is read from the report data, nothing is recalculated.
 */

/** Report bands from the % total — not the 1–5 rating-scale labels on a sheet (those can also say “ดี”). */
const ZONE_WORD: Record<BandTone, string> = { good: "✓ ดี", ok: "ปกติ", watch: "! ควรดู" };
const ZONE_CHIP: Record<BandTone, string> = {
  good: "border-band-good-border bg-band-good-bg text-band-good-fg",
  ok: "border-band-ok-border bg-band-ok-bg text-band-ok-fg",
  watch: "border-band-watch-border bg-band-watch-bg text-band-watch-fg",
};

function ZoneChip({ tone }: { tone: BandTone }) {
  return <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap", ZONE_CHIP[tone])}>{ZONE_WORD[tone]}</span>;
}

/** 60 to 100 on one bar: ควรดู below 80 is half of it, ปกติ and ดี a quarter each, with a marker where the score is. */
function Gauge({ value }: { value: number }) {
  const at = Math.min(100, Math.max(0, ((value - 60) / 40) * 100));
  return (
    <div className="mt-8" aria-hidden="true">
      <div className="relative">
        <span className="absolute -top-7 flex -translate-x-1/2 flex-col items-center text-sm font-bold tabular-nums" style={{ left: `${at}%` }}>
          {fmt(value)}
          <span className="size-0 border-x-[6px] border-t-[6px] border-x-transparent border-t-foreground" />
        </span>
        <div className="flex h-3.5 overflow-hidden rounded-full">
          <i className="block h-full w-1/2 bg-band-watch-bg" />
          <i className="block h-full w-1/4 bg-band-ok-bg" />
          <i className="block h-full w-1/4 bg-band-good-bg" />
        </div>
      </div>
      <div className="relative mt-1 h-6 text-sm text-muted-foreground">
        <span className="absolute left-0">60</span>
        <span className="absolute -translate-x-1/2" style={{ left: "50%" }}>80 ปกติ</span>
        <span className="absolute -translate-x-1/2" style={{ left: "75%" }}>90 ดี</span>
        <span className="absolute right-0">100</span>
      </div>
    </div>
  );
}

export function HeroCard({
  data,
  head,
  teamsToLook,
  onOpen,
  group = "ทั้งบริษัท",
}: {
  data: DetailOverview;
  head: ExecHeadline;
  teamsToLook: number;
  onOpen: (kind: "low" | "full" | "attn") => void;
  group?: string;
}) {
  const tone = head.avg === null ? null : bandOf(head.avg);
  // A box that opens a list has a border, a hover and an arrow; a box that only shows a number is flat, so nobody presses it for nothing.
  const stat = "relative flex min-h-11 flex-col rounded-lg px-3 py-2 text-left";
  const press = cn(stat, "border border-border bg-card pr-8 transition-colors hover:border-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-ring");
  const arrow = <ChevronRight className="absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />;
  return (
    <Card className="gap-3 p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className={CARD_TITLE}>คะแนนเฉลี่ย{group}</h3>
          <p className={CARD_NOTE}>{data.roundName || "รอบนี้"}</p>
        </div>
        {tone && <ZoneChip tone={tone} />}
      </div>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
        <span className="text-5xl leading-tight font-bold tabular-nums">{head.avg === null ? "-" : `${fmt(head.avg)}%`}</span>
        <Delta value={head.delta} className="text-sm" />
        <span className="text-sm text-muted-foreground">{head.delta === null ? "ยังไม่มีรอบก่อนให้เทียบ" : "จากรอบก่อน"}</span>
      </div>
      <p className="text-sm">
        มี{" "}
        <button type="button" onClick={() => onOpen("low")} className={cn("font-bold underline underline-offset-4", head.low > 0 ? "text-destructive" : "text-foreground")}>
          {head.low} คน
        </button>{" "}
        ที่คะแนนต่ำกว่า 80 และมี{" "}
        <button type="button" onClick={() => onOpen("attn")} className={cn("font-bold underline underline-offset-4", teamsToLook > 0 ? "text-destructive" : "text-foreground")}>
          {teamsToLook} แผนก
        </button>{" "}
        ที่ควรดู
      </p>
      {head.avg !== null && <Gauge value={head.avg} />}
      <div className="mt-1 grid grid-cols-3 gap-2">
        <button type="button" onClick={() => onOpen("low")} className={press}>
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            <AlertTriangle className="size-3.5 text-destructive" aria-hidden="true" />
            ต่ำกว่า 80
          </span>
          <b className={cn("text-lg whitespace-nowrap tabular-nums md:text-xl", head.low > 0 && "text-destructive")}>{head.low} คน</b>
          {arrow}
        </button>
        <button type="button" onClick={() => onOpen("full")} className={press}>
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            <Star className="size-3.5 text-success" aria-hidden="true" />
            ได้เต็ม 100
          </span>
          <b className="text-lg whitespace-nowrap tabular-nums md:text-xl">{head.full} คน</b>
          {arrow}
        </button>
        <div className={cn(stat, "bg-muted/60")}>
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
            ประเมินครบ
          </span>
          {head.asked === 0 ? (
            <b className="text-lg whitespace-nowrap md:text-xl">-</b>
          ) : head.asked > head.submitted ? (
            <b className="text-base whitespace-nowrap tabular-nums md:text-xl">ค้าง {head.asked - head.submitted} งาน</b>
          ) : (
            <b className="text-base whitespace-nowrap text-success tabular-nums md:text-xl">✓ ครบ {head.asked}</b>
          )}
        </div>
      </div>
      {head.full > 0 && head.fullPct >= 50 && <p className="text-sm text-warning">ครึ่งหนึ่งขึ้นไปของผู้ถูกประเมินได้เต็ม 100 อาจให้คะแนนง่ายเกินไป ลองดูรายคนก่อนสรุป</p>}
    </Card>
  );
}

/**
 * A few plain numbers on how well the round was run, so HR can tell a round with thin or rushed ratings from one with solid ones:
 * sheets in, raters per person, people with a single rater, how many people got a written comment, and how many sit at 100.
 * The same rows as the rest of the report; nothing is recalculated.
 */
export function HealthCard({ data }: { data: DetailOverview }) {
  const h = roundHealth(data.people, data.progress);
  const Stat = ({ label, value, note, warn }: { label: string; value: string; note?: string; warn?: boolean }) => (
    // Flat, no border: these only show a number and open nothing.
    <div className="rounded-lg bg-muted/60 px-3 py-2.5">
      <span className="block text-sm text-muted-foreground">{label}</span>
      <b className={cn("block text-2xl leading-snug tabular-nums", warn && "text-warning")}>{warn && <span aria-hidden="true">! </span>}{value}</b>
      {note && <span className="block text-sm text-muted-foreground">{note}</span>}
    </div>
  );
  return (
    <Card className="gap-3 p-4 md:p-5 print:hidden">
      <div>
        <h3 className={CARD_TITLE}>รอบนี้ทำได้ดีแค่ไหน</h3>
        <p className={CARD_NOTE}>ดูว่าคะแนนมาจากงานประเมินที่ครบและหลายมุมมองแค่ไหน</p>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <Stat label="ส่งงานประเมินแล้ว" value={data.progress.total > 0 ? `${h.submittedPct}%` : "-"} note={data.progress.total > 0 ? `${data.progress.submitted} จาก ${data.progress.total} งาน` : "ไม่มีข้อมูลจำนวนงาน"} warn={data.progress.total > 0 && h.submittedPct < 100} />
        <Stat label="ผู้ประเมินเฉลี่ยต่อคน" value={h.avgRaters === null ? "-" : `${fmt(h.avgRaters)} คน`} note="ยิ่งหลายมุมมอง คะแนนยิ่งเชื่อถือได้" />
        <Stat label="มีผู้ประเมินคนเดียว" value={`${h.oneRater} คน`} note={h.oneRater > 0 ? "ยังไม่มีมุมมองที่สอง" : undefined} warn={h.oneRater > 0} />
        <Stat label="มีความเห็นเขียนไว้" value={`${h.commentPct}%`} note="ของผู้ถูกประเมิน" />
        <Stat label="ได้เต็ม 100" value={`${h.atTopPct}%`} note={h.atTopPct >= 50 ? "อาจให้คะแนนง่ายเกินไป" : "ของผู้ถูกประเมิน"} warn={h.atTopPct >= 50} />
      </div>
      {h.noSheets > 0 && <p className="text-xs text-muted-foreground">{h.noSheets} คนเป็นคะแนนที่นำเข้าจากระบบเดิม ไม่มีใบประเมินในระบบ จึงไม่นับในตัวเลขผู้ประเมิน</p>}
    </Card>
  );
}

/** How many people are in each score range, in the three groups of the zones, with the share of each group. */
export function DistributionGrouped({ data }: { data: DetailOverview }) {
  const rows = data.bins.map((b) => ({ label: b.label, from: b.from, count: data.people.filter((p) => p.total >= b.from && p.total <= b.to).length }));
  const total = rows.reduce((s, r) => s + r.count, 0);
  const max = Math.max(1, ...rows.map((r) => r.count));
  const groups: { tone: BandTone; rule: string; rows: typeof rows }[] = [
    { tone: "good", rule: "90 ขึ้นไป", rows: rows.filter((r) => bandOf(r.from) === "good") },
    { tone: "ok", rule: "80 ถึง 89", rows: rows.filter((r) => bandOf(r.from) === "ok") },
    { tone: "watch", rule: "ต่ำกว่า 80", rows: rows.filter((r) => bandOf(r.from) === "watch") },
  ];
  return (
    <Card className="gap-3 p-4 md:p-5 print:break-inside-avoid">
      <div>
        <h3 className={CARD_TITLE}>คะแนนกระจายอย่างไร</h3>
        <p className={CARD_NOTE}>จำนวนคนตามแถบคะแนนรวม (%) ของ {data.roundName} — คนละอย่างกับชื่อระดับในใบให้คะแนน</p>
      </div>
      <div className="max-w-3xl space-y-3">
        {groups
          .filter((g) => g.rows.length > 0)
          .map((g) => {
            const sum = g.rows.reduce((s, r) => s + r.count, 0);
            return (
              <div key={g.tone}>
                <h4 className="mb-1 flex flex-wrap items-center gap-2 text-sm font-semibold">
                  <ZoneChip tone={g.tone} />
                  <span className="font-normal text-muted-foreground">
                    {g.rule} · {sum} คน{total > 0 ? ` (${Math.round((sum / total) * 100)}%)` : ""}
                  </span>
                </h4>
                {g.rows.map((r) => (
                  <div key={r.label} className="grid min-h-8 grid-cols-[4.5rem_minmax(0,1fr)_3.5rem] items-center gap-2.5">
                    <span className="text-right text-sm text-muted-foreground tabular-nums">{r.label}</span>
                    <span className="relative h-5 rounded bg-muted" aria-hidden="true">
                      {r.count > 0 && <span className="absolute inset-y-0 left-0 block rounded-r" style={{ width: `${Math.max(3, (r.count / max) * 100)}%`, background: toneFill(r.from) }} />}
                    </span>
                    <span className="text-sm tabular-nums">
                      <b>{r.count}</b> <span className="text-xs text-muted-foreground">คน</span>
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
      </div>
      <details className="text-sm print:hidden">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-primary md:min-h-8">ดูเป็นตาราง</summary>
        <table className="mt-1 w-full max-w-sm border-collapse text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 pr-3 font-medium">ช่วงคะแนน</th>
              <th className="py-1 pr-3 font-medium">กลุ่ม</th>
              <th className="py-1 text-right font-medium">จำนวนคน</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-border">
                <td className="py-1.5 pr-3">{r.label}</td>
                <td className="py-1.5 pr-3">
                  <ZoneChip tone={bandOf(r.from)} />
                </td>
                <td className="py-1.5 text-right tabular-nums">{r.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}
