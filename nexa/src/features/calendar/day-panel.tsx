"use client";

import { STATUS_META } from "@/features/attendance-status/status-meta";
import type { TodayStatus } from "@/features/attendance-status/status-rules";
import { Avatar as AvatarFrame, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { CalendarDayAttendance, CalendarDayPerson, CalendarItem } from "./types";

const SHOWN: TodayStatus[] = ["ABSENT", "ON_LEAVE", "LATE"];

/**
 * Light fills for the three head-count statuses, shared by the calendar cell chips, the key line and the day tiles.
 * Tinted background, dark status text and a thicker coloured left edge, all from the `--status-*` tokens, so a month full of
 * chips stays easy on the eyes. The icon and the word are always printed next to it, so colour is never the only signal.
 */
export const SOFT_STATUS: Record<"ABSENT" | "ON_LEAVE" | "LATE", string> = {
  ABSENT: "border-status-absent-border border-l-status-absent-dot bg-status-absent-bg text-status-absent-fg",
  ON_LEAVE: "border-status-leave-border border-l-status-leave-dot bg-status-leave-bg text-status-leave-fg",
  LATE: "border-status-late-border border-l-status-late-dot bg-status-late-bg text-status-late-fg",
};

/** Same edge colours on a white tile: the count tiles beside the calendar. */
const TILE_STATUS: Record<"ABSENT" | "ON_LEAVE" | "LATE", string> = {
  ABSENT: "border-status-absent-border border-l-status-absent-dot bg-card text-status-absent-fg",
  ON_LEAVE: "border-status-leave-border border-l-status-leave-dot bg-card text-status-leave-fg",
  LATE: "border-status-late-border border-l-status-late-dot bg-card text-status-late-fg",
};

/** First letter of a Thai or Latin name for the avatar circle, skipping leading vowels that are not a letter on their own. */
function initialOf(name: string): string {
  return Array.from(name.trim()).find((ch) => !/[เแโใไ]/.test(ch)) ?? "?";
}

/** Round badge before a name: the person's photo when they have one, the first letter on blue while it loads or when there is none. */
function Avatar({ name, src }: { name: string; src?: string | null }) {
  return (
    <AvatarFrame aria-hidden="true" className="size-8 text-sm">
      {src && <AvatarImage src={src} alt="" className="outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10" />}
      <AvatarFallback className="bg-[#1565c0] font-bold text-white dark:bg-[#7fb2f5] dark:text-[#0b1a2e]">{initialOf(name)}</AvatarFallback>
    </AvatarFrame>
  );
}

const GROUP_HELP: Record<string, string> = {
  ABSENT: "ไม่มีบันทึกเข้างาน และไม่มีใบลาที่อนุมัติ",
  ON_LEAVE: "มีใบลาที่อนุมัติแล้ว",
  LATE: "เข้างานหลังเวลา",
};

const MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];
const WEEKDAYS_FULL = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];

/** "2569-11-05" -> "พฤหัสบดีที่ 5 พฤศจิกายน 2569". */
export function dayLabel(iso: string): string {
  const weekday = WEEKDAYS_FULL[new Date(`${iso}T00:00:00Z`).getUTCDay()];
  return `${weekday}ที่ ${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(0, 4)) + 543}`;
}

/** "ลา: ชื่อ" (a leave bar on the calendar; older builds wrote "ลา — ชื่อ") -> "ชื่อ". */
const leaveName = (it: CalendarItem) => it.title.replace(/^ลา\s*[:—]\s*/, "");

/**
 * The clicked day, said plainly: how many people are absent, on leave and late, each in its own colour with an icon and a word
 * (never colour alone), then who they are. People who may see attendance get all three from the attendance rules; everyone else
 * gets only the approved leave already on the calendar.
 */
export function DayPanel({
  label,
  loading,
  day,
  leaveItems,
  solid = false,
}: {
  /** From dayLabel(). */
  label: string;
  loading: boolean;
  /** Present for people who may see attendance. */
  day: CalendarDayAttendance | null | undefined;
  /** Approved leave on that day from the month list (the only data everyone may see). */
  leaveItems: CalendarItem[];
  /** Desktop calendar look: edged tiles for counts above zero and an avatar before each name. Off for the phone calendar. */
  solid?: boolean;
}) {
  const leaveNames = [...new Set(leaveItems.map(leaveName))];

  return (
    <div className="space-y-3" data-testid="day-panel">
      <p className="text-sm font-semibold">{label}</p>

      {loading ? (
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 rounded-lg" />
          ))}
        </div>
      ) : day && !day.isFuture ? (
        <AttendanceBody day={day} solid={solid} />
      ) : (
        <LeaveOnlyBody names={leaveNames} future={!!day?.isFuture} solid={solid} />
      )}
    </div>
  );
}

/** The grey line beside a person: clock-in and minutes late for the late group, the department for everyone else. */
function personNote(status: TodayStatus, p: CalendarDayPerson): string {
  return status === "LATE" && p.clockIn ? `เข้า ${p.clockIn}${p.lateMinutes ? ` · สาย ${p.lateMinutes} นาที` : ""}` : p.department;
}

function CountTile({ status, count, solid }: { status: TodayStatus; count: number; solid: boolean }) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  if (solid) {
    // Coloured edge and text when there are people, plain when zero so the empty tiles do not compete with the full ones.
    const filled = count > 0 && (status === "ABSENT" || status === "ON_LEAVE" || status === "LATE");
    return (
      <div
        className={cn(
          "rounded-lg border px-2.5 py-2",
          filled ? cn("border-l-4", TILE_STATUS[status as "ABSENT" | "ON_LEAVE" | "LATE"]) : "border-border bg-card text-foreground",
        )}
      >
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          {meta.label}
        </div>
        <p className="text-[26px] leading-[1.3] font-bold tabular-nums">
          {count}
          <span className="ml-1 text-sm font-medium">คน</span>
        </p>
      </div>
    );
  }
  return (
    <div className={cn("rounded-lg border px-3 py-2", meta.surface, count === 0 && "opacity-60")}>
      <div className="flex items-center gap-1.5 text-sm font-semibold">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        {meta.label}
      </div>
      <p className="mt-0.5 text-2xl leading-none font-bold tabular-nums">
        {count}
        <span className="ml-1 text-sm font-medium">คน</span>
      </p>
    </div>
  );
}

function AttendanceBody({ day, solid }: { day: CalendarDayAttendance; solid: boolean }) {
  const softActivity =
    !day.isWorkingDay && (day.counts.LATE > 0 || day.counts.ON_LEAVE > 0 || day.people.length > 0);
  if (!day.isWorkingDay && !softActivity) {
    return (
      <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
        {day.nonWorkingReason ?? "วันหยุด"} ไม่นับขาดงาน
      </p>
    );
  }
  if (!day.isWorkingDay && softActivity) {
    return (
      <div className="space-y-3">
        <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
          {day.nonWorkingReason ?? "วันหยุด"} ไม่นับขาดงาน แต่มีคนลงเวลาหรือลา จึงยังแสดงสายและลา
        </p>
        <div className="grid grid-cols-2 gap-2">
          <CountTile status="ON_LEAVE" count={day.counts.ON_LEAVE} solid={solid} />
          <CountTile status="LATE" count={day.counts.LATE} solid={solid} />
        </div>
        {(["ON_LEAVE", "LATE"] as const).map((status) => {
          const people = day.people.filter((p) => p.status === status);
          if (people.length === 0) return null;
          const meta = STATUS_META[status];
          const Icon = meta.icon;
          return (
            <section key={status} className={cn("rounded-lg border p-2.5", meta.card)}>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                <span className={cn("size-2 rounded-full", meta.dot)} aria-hidden="true" />
                <Icon className="size-3.5" aria-hidden="true" />
                {meta.label} {people.length} คน
              </h3>
              <ul className="mt-1.5 space-y-1">
                {people.map((p) => (
                  <li key={p.employeeId} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 truncate font-medium">{p.name}</span>
                    <span className="shrink-0 text-sm text-muted-foreground">{personNote(status, p)}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    );
  }
  if (day.total === 0) {
    return <p className="text-sm text-muted-foreground">ไม่มีข้อมูลการลงเวลาของวันนี้</p>;
  }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <CountTile status="ABSENT" count={day.counts.ABSENT} solid={solid} />
        <CountTile status="ON_LEAVE" count={day.counts.ON_LEAVE} solid={solid} />
        <CountTile status="LATE" count={day.counts.LATE} solid={solid} />
      </div>
      <p className={solid ? "rounded-lg bg-muted px-3 py-2 text-sm text-foreground" : "text-sm text-muted-foreground"}>
        {solid ? <b className="font-bold">มาปกติ {day.counts.NORMAL} คน</b> : <>มาปกติ {day.counts.NORMAL} คน</>} จากทั้งหมด {day.total}{" "}
        คนที่ใช้แอพลงเวลา
        {day.notChecked > 0 &&
          (solid ? (
            <span className="mt-0.5 block text-sm text-muted-foreground">ไม่นับ {day.notChecked} คนที่ยังไม่เคยลงเวลา</span>
          ) : (
            ` (ไม่นับ ${day.notChecked} คนที่ยังไม่เคยลงเวลา)`
          ))}
      </p>

      {SHOWN.map((status) => {
        const people = day.people.filter((p) => p.status === status);
        if (people.length === 0) return null;
        const meta = STATUS_META[status];
        const Icon = meta.icon;
        return (
          <section key={status} className={cn("rounded-lg border p-2.5", meta.card)}>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <span className={cn("size-2 rounded-full", meta.dot)} aria-hidden="true" />
              <Icon className="size-3.5" aria-hidden="true" />
              {meta.label} {people.length} คน
              <span className="font-normal text-muted-foreground">· {GROUP_HELP[status]}</span>
            </h3>
            <ul className="mt-1.5 space-y-1">
              {people.map((p) => (
                <li
                  key={p.employeeId}
                  className={solid ? "flex items-center gap-2.5 py-1 text-sm" : "flex items-baseline justify-between gap-2 text-sm"}
                >
                  {solid ? (
                    <>
                      <Avatar name={p.name} src={p.avatarUrl} />
                      <div className="min-w-0">
                        <span className="block truncate leading-[1.4] font-semibold">{p.name}</span>
                        <span className="text-sm text-muted-foreground">{personNote(status, p)}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 truncate font-medium">{p.name}</span>
                      <span className="shrink-0 text-sm text-muted-foreground">{personNote(status, p)}</span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {day.people.some((p) => p.partialLeave) && (
        <p className="text-sm text-muted-foreground">
          ลาบางส่วน (รายชั่วโมง / ครึ่งวัน) แต่มาทำงาน:{" "}
          {day.people
            .filter((p) => p.partialLeave)
            .map((p) => p.name)
            .join(" ")}
        </p>
      )}
    </div>
  );
}

function LeaveOnlyBody({ names, future, solid }: { names: string[]; future: boolean; solid: boolean }) {
  const meta = STATUS_META.ON_LEAVE;
  const Icon = meta.icon;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <CountTile status="ON_LEAVE" count={names.length} solid={solid} />
      </div>
      {future && (
        <p className="text-sm text-muted-foreground">
          ยังไม่ถึงวันนี้ จึงนับขาดและสายไม่ได้ แสดงเฉพาะคนที่ลาล่วงหน้าและอนุมัติแล้ว
        </p>
      )}
      {names.length > 0 && (
        <section className={cn("rounded-lg border p-2.5", meta.card)}>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <span className={cn("size-2 rounded-full", meta.dot)} aria-hidden="true" />
            <Icon className="size-3.5" aria-hidden="true" />
            {meta.label} {names.length} คน
            <span className="font-normal text-muted-foreground">· {GROUP_HELP.ON_LEAVE}</span>
          </h3>
          <ul className="mt-1.5 space-y-1">
            {names.map((n) => (
              <li key={n} className={solid ? "flex items-center gap-2.5 py-1 text-sm" : "truncate text-sm font-medium"}>
                {solid ? (
                  <>
                    <Avatar name={n} />
                    <span className="min-w-0 truncate font-semibold">{n}</span>
                  </>
                ) : (
                  n
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
