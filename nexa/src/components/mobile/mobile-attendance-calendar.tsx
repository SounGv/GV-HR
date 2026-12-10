"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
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

const CELL: Record<DayKind, string> = {
  PRESENT: "bg-primary text-primary-foreground",
  LATE: "bg-status-late-dot text-[#3a2a00]",
  ABSENT: "bg-destructive text-destructive-foreground",
  ON_LEAVE: "bg-primary/80 text-primary-foreground",
  // Distinct from LATE (bright amber fill): holidays use a pale wash + border.
  HOLIDAY: "border border-status-late-border bg-status-late-bg text-status-late-fg",
  WEEKEND: "bg-muted text-muted-foreground",
  EMPTY: "bg-transparent text-foreground",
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
  const [holidayNote, setHolidayNote] = useState<string | null>(null);

  const year = Number(month.slice(0, 4));
  // Holiday colouring is optional — the calendar still works without holiday:read.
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
      setHolidayNote(holiday);
      return;
    }
    if (dow === 0 || dow === 6) {
      setHolidayNote("วันหยุดสุดสัปดาห์");
    }
  }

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
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onDay(iso, dow)}
              aria-label={`${day} ${THAI_MONTHS[m - 1]} ${y + 543}${
                kind !== "EMPTY" && kind !== "WEEKEND" && kind !== "HOLIDAY"
                  ? ` · ${ATTENDANCE_STATUS_LABEL[kind]}`
                  : kind === "HOLIDAY"
                    ? ` · วันหยุด${holidayByIso.get(iso) ? ` ${holidayByIso.get(iso)}` : ""}`
                    : kind === "WEEKEND"
                      ? " · วันหยุดสุดสัปดาห์"
                      : ""
              }`}
              aria-pressed={selected}
              className={cn(
                "flex aspect-square items-center justify-center rounded-md text-sm font-semibold tabular-nums transition-colors",
                CELL[kind],
                selected && "ring-2 ring-destructive ring-offset-1 ring-offset-background",
                isToday && !selected && kind === "EMPTY" && "ring-1 ring-primary/40",
              )}
            >
              {day}
            </button>
          );
        })}
      </div>

      <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-sm", CELL.PRESENT)} aria-hidden /> มาทำงาน
        </li>
        <li className="flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-sm", CELL.LATE)} aria-hidden /> มาสาย
        </li>
        <li className="flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-sm", CELL.ABSENT)} aria-hidden /> ขาดงาน
        </li>
        <li className="flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-sm", CELL.ON_LEAVE)} aria-hidden /> ลางาน
        </li>
        <li className="flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-sm", CELL.HOLIDAY)} aria-hidden /> วันหยุด
        </li>
      </ul>

      <Dialog open={!!holidayNote} onOpenChange={(o) => !o && setHolidayNote(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>วันหยุด</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-foreground">{holidayNote}</p>
          <DialogFooter>
            <Button type="button" onClick={() => setHolidayNote(null)}>
              ตกลง
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
