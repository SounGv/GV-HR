"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Flag,
  Plus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";
import { useDayAttendance, useMonth } from "@/features/calendar/hooks";
import { DayPanel, dayLabel } from "@/features/calendar/day-panel";
import type { CalendarItem, CalendarSource, MyDayStatus } from "@/features/calendar/types";
import { MobileScreen } from "./mobile-screen";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { StatusChip, TONE_ICON, type StatusTone } from "@/components/shared/status-chip";
import { focusOutline } from "@/components/ui/selectable-card";

const THAI_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];
const WEEKDAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

const SOURCE_ICON: Record<CalendarSource, LucideIcon> = {
  holiday: Flag,
  leave: CalendarDays,
  training: BookOpen,
  event: CalendarCheck,
  evaluation: ClipboardCheck,
  meeting: Users,
};
const SOURCE_LABEL: Record<CalendarSource, string> = {
  holiday: "วันหยุด",
  leave: "การลา",
  training: "อบรม",
  event: "กิจกรรม",
  evaluation: "ประเมินผล",
  meeting: "นัดประชุม",
};

/** The viewer's own day status: an icon and a word (a one-letter badge such as ล or ป had to be learned, and red meant two different things). */
const MY_STATUS: Record<MyDayStatus, { tone: StatusTone; label: string; icon?: LucideIcon }> = {
  PRESENT: { tone: "success", label: "มาทำงาน" },
  LATE: { tone: "warning", label: "มาสาย" },
  LEAVE: { tone: "info", label: "ลา", icon: CalendarDays },
  ABSENT: { tone: "danger", label: "ไม่ลงเวลา" },
  HOLIDAY: { tone: "neutral", label: "วันหยุดประจำปี" },
  WEEKEND: { tone: "neutral", label: "วันหยุด" },
};
const TONE_TEXT: Record<StatusTone, string> = {
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
  info: "text-accent-foreground",
  primary: "text-accent-foreground",
  neutral: "text-muted-foreground",
};
/** Days worth a line in the list even with nothing scheduled: the ones the person should look at. */
const NOTABLE: ReadonlySet<MyDayStatus> = new Set(["LATE", "LEAVE", "ABSENT"]);
const SUMMARY_ORDER: MyDayStatus[] = ["PRESENT", "LATE", "LEAVE", "ABSENT"];

function statusIcon(s: MyDayStatus): LucideIcon {
  return MY_STATUS[s].icon ?? TONE_ICON[MY_STATUS[s].tone];
}

// Bangkok date on server and browser alike: the server runs in UTC, so a plain Date() disagreed with the browser between 00:00 and 07:00 (hydration error #418).
function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
}
function currentMonth(): string {
  return todayIso().slice(0, 7);
}
function addMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

type View = "list" | "month";

/**
 * Mobile "ปฏิทินองค์กร": a list of the days that have something (default) or the month grid. Same `useMonth()` data as the
 * desktop CalendarView. The grid's day cells show the person's own status as an icon and the number of items; the selected
 * day's items list below it.
 */
export function MobileCalendarView() {
  const { can } = useAuth();
  const canManage = can("calendar:create");
  const canSeeAttendance = can("attendance:approve") || can("attendance:manage");

  const [month, setMonth] = useState(currentMonth());
  const [selected, setSelected] = useState<string | null>(todayIso());
  // Approvers read each day's late / absent people in the grid's day panel, so they start there; everyone else starts on the list.
  const [view, setView] = useState<View>(canSeeAttendance ? "month" : "list");
  const [showPast, setShowPast] = useState(false);
  /** Changing month moves the picked day with it (today in the current month, else the 1st), so the list never shows a day from a month that is not loaded. */
  const goToMonth = (next: string) => {
    setMonth(next);
    setSelected(next === currentMonth() ? todayIso() : `${next}-01`);
    setShowPast(false);
  };

  const { data, isLoading, isError, refetch } = useMonth(month);
  const items = useMemo(() => data?.data.items ?? [], [data]);
  const myStatus = useMemo(() => data?.data.myStatus ?? {}, [data]);

  const bucket = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const it of items) {
      const arr = map.get(it.date) ?? [];
      arr.push(it);
      map.set(it.date, arr);
    }
    return map;
  }, [items]);

  const cells = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const startWeekday = first.getUTCDay();
    const gridStart = new Date(first.getTime() - startWeekday * 86_400_000);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(gridStart.getTime() + i * 86_400_000);
      const iso = d.toISOString().slice(0, 10);
      return { iso, day: d.getUTCDate(), inMonth: d.getUTCMonth() === m - 1 };
    });
  }, [month]);

  const [y, m] = month.split("-").map(Number);
  const monthLabel = `${THAI_MONTHS[m - 1]} ${y + 543}`;
  const today = todayIso();

  /** Days with items, today, and past days the person should look at (late, leave, absent). */
  const listDays = useMemo(() => {
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const out: string[] = [];
    for (let d = 1; d <= count; d++) {
      const iso = `${month}-${String(d).padStart(2, "0")}`;
      const status = myStatus[iso];
      if (iso === today || bucket.has(iso) || (iso < today && status && NOTABLE.has(status))) out.push(iso);
    }
    return out;
  }, [month, y, m, today, bucket, myStatus]);

  const summary = useMemo(() => {
    const counts: Record<MyDayStatus, number> = { PRESENT: 0, LATE: 0, LEAVE: 0, ABSENT: 0, HOLIDAY: 0, WEEKEND: 0 };
    for (const [iso, s] of Object.entries(myStatus)) if (iso <= today) counts[s] += 1;
    return counts;
  }, [myStatus, today]);
  const hasSummary = Object.keys(myStatus).length > 0;

  const selectedItems = selected ? bucket.get(selected) ?? [] : [];
  const selectedLeave = selectedItems.filter((it) => it.source === "leave");
  const selectedOther = selectedItems.filter((it) => it.source !== "leave");
  const dayQuery = useDayAttendance(selected, canSeeAttendance);
  const newEventHref = selected ? `/calendar/events/new?date=${selected}` : "/calendar/events/new";

  // Only the current month folds its past days away; a past or future month shows every day it has.
  const foldPast = month === currentMonth();
  const pastDays = foldPast ? listDays.filter((d) => d < today) : [];
  const shownDays = foldPast ? listDays.filter((d) => d >= today) : listDays;

  return (
    <MobileScreen title="ปฏิทินองค์กร" backHref="/dashboard" contentClassName="space-y-3.5 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => goToMonth(addMonth(month, -1))}
          aria-label="เดือนก่อน"
          className={cn("flex size-11 items-center justify-center rounded-full bg-card active:scale-95", focusOutline)}
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
        <p className="text-base font-semibold text-foreground">{monthLabel}</p>
        <button
          type="button"
          onClick={() => goToMonth(addMonth(month, 1))}
          aria-label="เดือนถัดไป"
          className={cn("flex size-11 items-center justify-center rounded-full bg-card active:scale-95", focusOutline)}
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => goToMonth(currentMonth())}
          className={cn("ml-1 inline-flex min-h-11 shrink-0 items-center rounded-sm bg-card px-4 text-sm font-medium text-primary", focusOutline)}
        >
          วันนี้
        </button>
      </div>

      {isError ? (
        <ErrorState onRetry={() => refetch()} />
      ) : (
        <>
          {hasSummary && (
            <div className="gv-lg-card p-3">
              <p className="mb-2 text-sm font-semibold text-muted-foreground">ของฉันเดือนนี้ (ถึงวันนี้)</p>
              <div className="grid grid-cols-4 gap-2">
                {SUMMARY_ORDER.map((s) => {
                  const Icon = statusIcon(s);
                  return (
                    <div key={s} className="flex flex-col items-start gap-0.5">
                      <span className="text-xl font-semibold leading-snug tabular-nums">{summary[s]}</span>
                      <span className={cn("flex items-center gap-1 text-sm leading-snug", TONE_TEXT[MY_STATUS[s].tone])}>
                        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                        {MY_STATUS[s].label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div role="group" aria-label="มุมมองปฏิทิน" className="grid grid-cols-2 gap-1 rounded-lg bg-surface-muted p-1">
            {(
              [
                ["list", "รายการ"],
                ["month", "ทั้งเดือน"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => setView(value)}
                className={cn(
                  "min-h-11 rounded-md text-sm font-semibold",
                  view === value ? "border border-border bg-card text-primary" : "text-muted-foreground",
                  focusOutline,
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {view === "list" ? (
            <ListView
              loading={isLoading}
              pastDays={pastDays}
              shownDays={shownDays}
              showPast={showPast}
              onTogglePast={() => setShowPast((v) => !v)}
              today={today}
              bucket={bucket}
              myStatus={myStatus}
              canManage={canManage}
              addHref={`/calendar/events/new?date=${today}`}
            />
          ) : (
            <>
              <div className="gv-lg-card p-2">
                <div className="grid grid-cols-7 gap-0.5">
                  {WEEKDAYS.map((w) => (
                    <div key={w} className="py-1 text-center text-sm font-medium text-muted-foreground">
                      {w}
                    </div>
                  ))}
                  {isLoading
                    ? Array.from({ length: 42 }, (_, i) => <div key={i} className="h-[52px] animate-pulse rounded-lg bg-muted" />)
                    : cells.map((c) => {
                        const n = bucket.get(c.iso)?.length ?? 0;
                        const status = myStatus[c.iso];
                        const Icon = status ? statusIcon(status) : null;
                        return (
                          <button
                            key={c.iso}
                            type="button"
                            aria-label={`${c.day} ${THAI_MONTHS[Number(c.iso.slice(5, 7)) - 1]}${status ? ` ${MY_STATUS[status].label}` : ""}${n ? ` ${n} รายการ` : ""}`}
                            aria-pressed={selected === c.iso}
                            onClick={() => {
                              setSelected(c.iso);
                              // A grey day belongs to the month before or after: open that month so its events load.
                              if (!c.inMonth) setMonth(c.iso.slice(0, 7));
                            }}
                            className={cn(
                              "flex min-h-[52px] flex-col items-center justify-start gap-0.5 rounded-lg border pt-1 pb-0.5 text-sm transition-colors motion-reduce:transition-none",
                              c.inMonth ? "bg-card" : "text-muted-foreground",
                              selected === c.iso ? "border-2 border-primary" : "border-transparent",
                              focusOutline,
                            )}
                          >
                            <span
                              className={cn(
                                "flex size-[26px] items-center justify-center rounded-full font-medium tabular-nums",
                                c.iso === today && "bg-primary font-semibold text-primary-foreground",
                              )}
                            >
                              {c.day}
                            </span>
                            <span className="flex min-h-4 items-center gap-0.5">
                              {Icon && status && <Icon className={cn("size-3.5", TONE_TEXT[MY_STATUS[status].tone])} aria-hidden="true" />}
                              {n > 0 && (
                                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-xs font-semibold text-accent-foreground tabular-nums">
                                  {n}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                </div>
                <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 px-3 pt-2 pb-3 text-sm text-muted-foreground">
                  {(["PRESENT", "LATE", "LEAVE", "ABSENT", "WEEKEND"] as const).map((s) => {
                    const Icon = statusIcon(s);
                    return (
                      <span key={s} className="flex items-center gap-1.5 leading-snug">
                        <Icon className={cn("size-3.5 shrink-0", TONE_TEXT[MY_STATUS[s].tone])} aria-hidden="true" />
                        {MY_STATUS[s].label}
                      </span>
                    );
                  })}
                  <span className="flex items-center gap-1.5 leading-snug">
                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-xs font-semibold text-accent-foreground">
                      2
                    </span>
                    จำนวนรายการ
                  </span>
                </div>
              </div>

              <div className="gv-lg-card p-3.5">
                {selected ? (
                  <DayPanel
                    label={dayLabel(selected)}
                    loading={canSeeAttendance && dayQuery.isLoading}
                    day={dayQuery.data?.data}
                    leaveItems={selectedLeave}
                  />
                ) : (
                  <p className="text-sm font-semibold text-foreground">เลือกวันที่</p>
                )}
                <p className="mt-4 border-t border-border pt-3 text-sm font-semibold text-muted-foreground">
                  วันหยุด กิจกรรม และนัดหมาย
                </p>
                <div className="mt-3 space-y-2">
                  {selectedOther.length === 0 ? (
                    <p className="text-sm text-muted-foreground">ไม่มีรายการอื่นในวันนี้</p>
                  ) : (
                    selectedOther.map((it) => <ItemRow key={it.id} item={it} />)
                  )}
                  {canManage && selected && (
                    <Link
                      href={newEventHref}
                      className={cn(
                        "flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-sm font-medium text-muted-foreground",
                        focusOutline,
                      )}
                    >
                      <Plus className="size-4" aria-hidden="true" /> เพิ่มกิจกรรมวันนี้
                    </Link>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </MobileScreen>
  );
}

function ListView({
  loading,
  pastDays,
  shownDays,
  showPast,
  onTogglePast,
  today,
  bucket,
  myStatus,
  canManage,
  addHref,
}: {
  loading: boolean;
  pastDays: string[];
  shownDays: string[];
  showPast: boolean;
  onTogglePast: () => void;
  today: string;
  bucket: Map<string, CalendarItem[]>;
  myStatus: Record<string, MyDayStatus>;
  canManage: boolean;
  addHref: string;
}) {
  if (loading) {
    return (
      <div className="gv-lg-card space-y-3 p-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    );
  }
  if (pastDays.length + shownDays.length === 0) {
    return (
      <>
        <EmptyState
          icon={CalendarDays}
          title="เดือนนี้ยังไม่มีวันหยุดหรือนัดหมาย"
          description={canManage ? "กด เพิ่มกิจกรรม เพื่อลงปฏิทินให้ทุกคนเห็น" : undefined}
        />
        {canManage && <AddButton href={addHref} />}
      </>
    );
  }
  return (
    <>
      {pastDays.length > 0 &&
        (showPast ? (
          <>
            <div className="gv-lg-card divide-y divide-border">
              {pastDays.map((iso) => (
                <DayBlock key={iso} iso={iso} today={today} items={bucket.get(iso) ?? []} status={myStatus[iso]} />
              ))}
            </div>
            <PastToggle onClick={onTogglePast} open label="ซ่อนวันที่ผ่านมาแล้ว" />
          </>
        ) : (
          <PastToggle onClick={onTogglePast} open={false} label={`ดูวันที่ผ่านมาแล้วในเดือนนี้ (${pastDays.length} วัน)`} />
        ))}
      {shownDays.length > 0 && (
        <div className="gv-lg-card divide-y divide-border">
          {shownDays.map((iso) => (
            <DayBlock key={iso} iso={iso} today={today} items={bucket.get(iso) ?? []} status={myStatus[iso]} />
          ))}
        </div>
      )}
      {canManage && <AddButton href={addHref} />}
    </>
  );
}

function PastToggle({ onClick, open, label }: { onClick: () => void; open: boolean; label: string }) {
  const Icon = open ? ChevronUp : ChevronDown;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className={cn(
        "flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-sm font-semibold text-primary",
        focusOutline,
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      {label}
    </button>
  );
}

function AddButton({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "flex min-h-12 w-full items-center justify-center gap-1.5 rounded-lg bg-primary text-sm font-semibold text-primary-foreground",
        focusOutline,
      )}
    >
      <Plus className="size-4" aria-hidden="true" /> เพิ่มกิจกรรม
    </Link>
  );
}

function DayBlock({
  iso,
  today,
  items,
  status,
}: {
  iso: string;
  today: string;
  items: CalendarItem[];
  status: MyDayStatus | undefined;
}) {
  const isToday = iso === today;
  const weekday = new Date(`${iso}T00:00:00Z`).getUTCDay();
  // Today always shows the person's own status; other days only when it is one to look at.
  const chip = status && (isToday || NOTABLE.has(status)) ? MY_STATUS[status] : null;
  return (
    <div className="flex gap-3 p-3">
      <div className="flex w-12 shrink-0 flex-col items-center leading-snug">
        <span className={cn("text-sm", isToday ? "font-semibold text-primary" : "text-muted-foreground")}>{WEEKDAYS[weekday]}</span>
        <span
          className={cn(
            "flex size-10 items-center justify-center rounded-full text-xl font-semibold tabular-nums",
            isToday && "bg-primary text-primary-foreground",
          )}
        >
          {Number(iso.slice(8))}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex min-h-6 flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{isToday ? "วันนี้" : dayLabel(iso)}</span>
          {chip && status && <StatusChip tone={chip.tone} label={chip.label} icon={MY_STATUS[status].icon} />}
        </div>
        {items.map((it) => (
          <ItemRow key={it.id} item={it} />
        ))}
      </div>
    </div>
  );
}

function ItemRow({ item }: { item: CalendarItem }) {
  const Icon = SOURCE_ICON[item.source];
  const className = "flex min-h-11 items-start gap-2.5 rounded-lg border border-border bg-card px-2.5 py-2";
  const body = (
    <>
      <span
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-md",
          item.source === "holiday" ? "bg-surface-muted text-muted-foreground" : "bg-accent text-accent-foreground",
        )}
      >
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium leading-snug break-words">{item.title}</span>
        <span className="block text-sm leading-snug text-muted-foreground">{SOURCE_LABEL[item.source]}</span>
      </span>
    </>
  );
  return item.href ? (
    <Link href={item.href} className={cn(className, focusOutline)}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
