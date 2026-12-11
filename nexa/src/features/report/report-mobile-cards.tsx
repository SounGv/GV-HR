import { useState } from "react";
import { CalendarDays, CircleX, Clock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PhotoCell, type PhotoPreview } from "./report-photo-cell";
import { ReportStatusBadge, dailyCardClass, dailyPhotoPreview, type DisplayColumn } from "./attendance-row-style";
import { cn } from "@/lib/utils";
import { RowFace } from "./row-face";
import { cellValue, columnLabel, type ReportResult } from "./types";

// Naive but low-risk: report status text is always Thai and drawn from a
// small, known vocabulary (see ATTENDANCE_STATUS_LABEL/EXPENSE_STATUS_LABEL/
// etc. in report/service.ts) — matching by substring is enough to color the
// dot without needing per-report-type config here.
const POSITIVE_WORDS = ["อนุมัติแล้ว", "มาทำงาน", "จ่ายแล้ว", "เรียบร้อย"];
const NEGATIVE_WORDS = ["รอ", "ไม่อนุมัติ", "มาสาย", "ขาดงาน", "ยกเลิก", "ปฏิเสธ", "ติดลบ"];

function statusTone(value: string): "positive" | "negative" | "neutral" {
  if (POSITIVE_WORDS.some((w) => value.includes(w))) return "positive";
  if (NEGATIVE_WORDS.some((w) => value.includes(w))) return "negative";
  return "neutral";
}

function fmtNum(v: string | number | undefined) {
  if (v == null) return "-";
  return typeof v === "number" ? v.toLocaleString("th-TH") : v;
}

// Whichever of these a report's columns happen to include become the card's
// header/subheader — the rest render as label:value rows below. Every
// report type shares this same generic layout instead of one hand-built
// card per report type.
function photoMeta(row: Record<string, string | number>, key: string) {
  const { title, lines } = dailyPhotoPreview(row, key, "");
  return { title, lines };
}

/** Monthly attendance report: the three things HR looks for first, as chips with an icon and a word (never colour alone). */
function MonthlyChips({ row }: { row: Record<string, string | number> }) {
  if (!("lateTime" in row)) return null;
  const n = (k: string) => (typeof row[k] === "number" ? (row[k] as number) : 0);
  const chips: { key: string; icon: typeof Clock; text: string; className: string }[] = [];
  if (n("late") > 0)
    chips.push({
      key: "late",
      icon: Clock,
      text: `สาย ${n("late")} ครั้ง${row.lateTime && row.lateTime !== "-" ? ` · ${row.lateTime} ชม.` : ""}`,
      className: "border-status-late-border bg-status-late-bg text-status-late-fg",
    });
  if (n("absent") > 0)
    chips.push({ key: "absent", icon: CircleX, text: `ขาดงาน ${n("absent")} วัน`, className: "border-status-absent-border bg-status-absent-bg text-status-absent-fg" });
  if (n("leave") > 0)
    chips.push({ key: "leave", icon: CalendarDays, text: `ลา ${n("leave")} วัน`, className: "border-status-leave-border bg-status-leave-bg text-status-leave-fg" });
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2">
      {chips.map(({ key, icon: Icon, text, className }) => (
        <span key={key} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm font-medium", className)}>
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          {text}
        </span>
      ))}
    </div>
  );
}

const PAGE_SIZE = 30;
const HEADER_KEYS = ["name", "code"];
const SUBHEADER_KEYS = ["date", "status"];

/**
 * Mobile-only (md:hidden) card list — the report table's alternative to
 * horizontal scrolling on narrow screens. Purely a different rendering of
 * the same result.columns/result.rows the desktop <Table> already uses.
 */
export function ReportMobileCards({
  result,
  onOpenPhoto,
  columns,
  isDaily = false,
  onOpenName,
}: {
  result: ReportResult;
  onOpenPhoto: (photo: PhotoPreview) => void;
  /** Columns to show (daily report: main set, plus extras when toggled). Defaults to every column. */
  columns?: DisplayColumn[];
  /** Daily attendance report: tint each card by status and read the status from `statusKey`. */
  isDaily?: boolean;
  /** When set, the name in each card becomes a button (leave report: opens that person's year). */
  onOpenName?: (row: Record<string, string | number>) => void;
}) {
  const all: DisplayColumn[] = columns ?? result.columns;
  const headerCols = all.filter((c) => HEADER_KEYS.includes(c.key));
  const subheaderCols = all.filter((c) => SUBHEADER_KEYS.includes(c.key));
  const usedKeys = new Set([...headerCols, ...subheaderCols].map((c) => c.key));
  const bodyCols = all.filter((c) => !usedKeys.has(c.key));

  // A long report (87 people) used to be one endless scroll; the phone shows 30 cards and a button for the next 30.
  const [limit, setLimit] = useState(PAGE_SIZE);
  const shown = result.rows.slice(0, limit);

  return (
    <div className="space-y-3 md:hidden">
      {shown.map((row, i) => {
        const tone = isDaily ? dailyCardClass(row) : {};
        return (
        <Card key={i} className={cn("gap-0 overflow-hidden p-0", tone.card)}>
          {(headerCols.length > 0 || subheaderCols.length > 0) && (
            <div className={cn("space-y-1 border-b border-border bg-muted/40 px-4 py-3", tone.header)}>
              {headerCols.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <RowFace row={row} className="size-9" />
                  {headerCols.map((c) =>
                    c.key === "name" && onOpenName ? (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => onOpenName(row)}
                        className="min-h-11 text-left font-semibold text-primary underline-offset-2 hover:underline"
                      >
                        {row[c.key]}
                      </button>
                    ) : (
                      <span
                        key={c.key}
                        className={c.key === "name" ? "font-semibold text-foreground" : "text-sm text-muted-foreground"}
                      >
                        {row[c.key]}
                      </span>
                    ),
                  )}
                </div>
              )}
              {subheaderCols.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-sm">
                  {subheaderCols.map((c) => {
                    if (c.key !== "status") {
                      return (
                        <span key={c.key} className="text-muted-foreground">
                          {row[c.key]}
                        </span>
                      );
                    }
                    if (isDaily && row.statusKey) {
                      return <ReportStatusBadge key={c.key} statusKey={String(row.statusKey)} />;
                    }
                    const tone = statusTone(String(row[c.key] ?? ""));
                    return (
                      <span key={c.key} className="flex items-center gap-1.5 font-medium">
                        <span
                          className={
                            "size-2 rounded-full " +
                            (tone === "positive" ? "bg-emerald-500" : tone === "negative" ? "bg-amber-500" : "bg-muted-foreground")
                          }
                        />
                        {row[c.key]}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <MonthlyChips row={row} />
          <dl className="divide-y divide-border">
            {/* A zero in a dashZero column has nothing to say on a phone card: the chips above and the rows that remain tell the story. */}
            {bodyCols.filter((c) => !(c.dashZero && (row[c.key] === 0 || row[c.key] === "-"))).map((c) => (
              <div key={c.key} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                <dt className="text-muted-foreground">{columnLabel(c)}</dt>
                <dd className={c.numeric ? "text-right font-medium tabular-nums" : "text-right font-medium"}>
                  {c.photo ? (
                    <PhotoCell
                      url={row[c.key]}
                      onOpen={onOpenPhoto}
                      {...(isDaily ? photoMeta(row, c.key) : {})}
                    />
                  ) : (
                    fmtNum(c.value ? c.value(row) : cellValue(c, row))
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </Card>
        );
      })}
      {result.rows.length > limit && (
        <Button variant="outline" className="h-11 w-full" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
          แสดงเพิ่ม (เหลือ {result.rows.length - limit} จาก {result.rows.length})
        </Button>
      )}
    </div>
  );
}
