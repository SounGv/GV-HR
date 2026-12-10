"use client";

import { useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Clock, Plane, Star, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/features/auth/auth-context";
import { ATTENDANCE_STATUS_LABEL } from "@/features/attendance/status-badge";
import type { AttendanceRecord, AttendanceStatus } from "@/features/attendance/types";
import { useHolidays } from "@/features/holiday/hooks";
import { bangkokParts } from "@/lib/datetime";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];
const THAI_MONTHS = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
];

const DAY_MS = 86_400_000;
/** How many records the attendance list returns at most (features/attendance/service.ts, `take`). */
const LOADED_LIMIT = 200;

function isoOfUtcDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function monthKeyFromParts(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function addMonth(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return monthKeyFromParts(d.getUTCFullYear(), d.getUTCMonth() + 1);
}

function daysInMonth(key: string): { iso: string; day: number; dow: number }[] {
  const [y, m] = key.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1));
  const next = new Date(Date.UTC(y, m, 1));
  const out: { iso: string; day: number; dow: number }[] = [];
  for (let t = start.getTime(); t < next.getTime(); t += DAY_MS) {
    const d = new Date(t);
    out.push({ iso: isoOfUtcDate(d), day: d.getUTCDate(), dow: d.getUTCDay() });
  }
  return out;
}

/** Monday-first column index (จ=0 … อา=6). */
function mondayIndex(dow: number): number {
  return (dow + 6) % 7;
}

type DayKind = AttendanceStatus | "HOLIDAY" | "WEEKEND" | "EMPTY";

// Colour never says it alone: every kind that is not a blank day also carries an icon (and the legend a word).
const CELL: Record<DayKind, string> = {
  PRESENT: "bg-primary text-primary-foreground",
  LATE: "border border-status-late-border bg-status-late-bg text-status-late-fg",
  ABSENT: "bg-destructive text-destructive-foreground",
  ON_LEAVE: "border-2 border-primary bg-card text-primary",
  // A listed holiday is not a status: neutral, dashed.
  HOLIDAY: "border border-dashed border-border bg-muted text-foreground",
  WEEKEND: "bg-transparent text-muted-foreground",
  EMPTY: "bg-transparent text-foreground",
};

const KIND_ICON: Partial<Record<DayKind, LucideIcon>> = {
  PRESENT: Check,
  LATE: Clock,
  ABSENT: X,
  ON_LEAVE: Plane,
  HOLIDAY: Star,
};

/**
 * Favpo-style month grid for the phone attendance history: colour says the kind of day,
 * words in the legend say which, and a tap opens the same detail dialog as the list (or a
 * short holiday note when that day has no punch).
 */
export function MobileAttendanceCalendar({
  records,
  onSelectRecord,
}: {
  records: AttendanceRecord[];
  onSelectRecord: (record: AttendanceRecord) => void;
}) {
  const { can } = useAuth();
  const canReadHolidays = can("holiday:read");
  const today = bangkokParts();
  const [month, setMonth] = useState(() => monthKeyFromParts(today.year, today.month));
  const [selectedIso, setSelectedIso] = useState<string | null>(() =>
    isoOfUtcDate(today.dateUTC),
  );
  const [note, setNote] = useState<{ title: string; body: string } | null>(null);

  const year = Number(month.slice(0, 4));
  // Holiday colouring is optional: the calendar still works without holiday:read.
  const holidaysQ = useHolidays(year, { enabled: canReadHolidays });
  const holidayByIso = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of holidaysQ.data?.data ?? []) {
      map.set(h.date.slice(0, 10), h.name);
    }
    return map;
  }, [holidaysQ.data]);

  const byIso = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of records) map.set(r.workDate.slice(0, 10), r);
    return map;
  }, [records]);

  const cells = useMemo(() => daysInMonth(month), [month]);
  const lead = cells.length ? mondayIndex(cells[0].dow) : 0;
  const todayIso = isoOfUtcDate(today.dateUTC);
  const [y, m] = month.split("-").map(Number);

  function kindFor(iso: string, dow: number): DayKind {
    const rec = byIso.get(iso);
    if (rec) return rec.status;
    if (holidayByIso.has(iso)) return "HOLIDAY";
    if (dow === 0 || dow === 6) return "WEEKEND";
    return "EMPTY";
  }

  function onDay(iso: string, dow: number) {
    setSelectedIso(iso);
    const rec = byIso.get(iso);
    if (rec) {
      onSelectRecord(rec);
      return;
    }
    const holiday = holidayByIso.get(iso);
    if (holiday) {
      setNote({ title: "วันหยุดประจำปี", body: holiday });
      return;
    }
    if (dow === 0 || dow === 6) {
      setNote({ title: "วันหยุดสุดสัปดาห์", body: "วันนี้ไม่มีบันทึกการลงเวลา" });
    }
  }

  // The list behind this calendar holds only the latest LOADED_LIMIT records, so an older month can look empty
  // when the data was simply not loaded.
  const oldestLoaded = records.reduce<string | null>((min, r) => {
    const d = r.workDate.slice(0, 10);
    return min === null || d < min ? d : min;
  }, null);
  const monthEnd = cells.length ? cells[cells.length - 1].iso : month;
  const beyondLoaded = records.length >= LOADED_LIMIT && oldestLoaded !== null && monthEnd < oldestLoaded;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label="เดือนก่อน"
          onClick={() => setMonth((k) => addMonth(k, -1))}
        >
          <ChevronLeft className="size-5" />
        </Button>
        <p className="text-sm font-semibold text-foreground">
          {THAI_MONTHS[m - 1]} {y + 543}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label="เดือนถัดไป"
          onClick={() => setMonth((k) => addMonth(k, 1))}
        >
          <ChevronRight className="size-5" />
        </Button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1">
            {w}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: lead }).map((_, i) => (
          <div key={`pad-${i}`} />
        ))}
        {cells.map(({ iso, day, dow }) => {
          const kind = kindFor(iso, dow);
          const selected = selectedIso === iso;
          const isToday = iso === todayIso;
          const Icon = KIND_ICON[kind];
          const word =
            kind === "HOLIDAY"
              ? `วันหยุด ${holidayByIso.get(iso) ?? ""}`.trim()
              : kind === "WEEKEND"
                ? "วันหยุดสุดสัปดาห์"
                : kind === "EMPTY"
                  ? ""
                  : ATTENDANCE_STATUS_LABEL[kind];
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onDay(iso, dow)}
              aria-label={`${day} ${THAI_MONTHS[m - 1]} ${y + 543}${word ? ` ${word}` : ""}`}
              aria-pressed={selected}
              className={cn(
                "relative flex aspect-square items-center justify-center rounded-md text-sm font-semibold tabular-nums transition-colors",
                CELL[kind],
                selected && "ring-2 ring-foreground ring-offset-1 ring-offset-background",
                isToday && !selected && kind === "EMPTY" && "ring-1 ring-primary/40",
              )}
            >
              {day}
              {Icon && <Icon className="absolute right-0.5 top-0.5 size-3" aria-hidden />}
            </button>
          );
        })}
      </div>

      {beyondLoaded && (
        <p className="rounded-lg border border-border bg-muted/40 p-2.5 text-sm text-muted-foreground">
          เดือนนี้เก่ากว่าข้อมูลที่โหลดมา ({LOADED_LIMIT} รายการล่าสุด) จึงยังไม่แสดงผลลงเวลา
        </p>
      )}

      <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
        {(
          [
            ["PRESENT", "มาทำงาน"],
            ["LATE", "มาสาย"],
            ["ABSENT", "ขาดงาน"],
            ["ON_LEAVE", "ลางาน"],
            ["HOLIDAY", "วันหยุดประจำปี"],
          ] as const
        ).map(([k, label]) => {
          const Icon = KIND_ICON[k];
          return (
            <li key={k} className="flex items-center gap-1.5">
              <span className={cn("flex size-4 items-center justify-center rounded-sm", CELL[k])} aria-hidden>
                {Icon && <Icon className="size-3" />}
              </span>
              {label}
            </li>
          );
        })}
      </ul>

      <Dialog open={!!note} onOpenChange={(o) => !o && setNote(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{note?.title}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-foreground">{note?.body}</p>
          <DialogFooter>
            <Button type="button" onClick={() => setNote(null)}>
              ปิด
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
