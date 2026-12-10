import type { ReactNode } from "react";
import Link from "next/link";
import type { ComponentType } from "react";
import { ArrowDown, Check, Clock, TriangleAlert } from "lucide-react";
import { GvAbsentIcon, GvCheckinIcon, GvLateIcon, GvLeaveIcon, type GvIconProps } from "@/components/shared/gv-icons";

import { CountUp } from "@/components/shared/count-up";
import { MiniSpark } from "@/features/dashboard/mini-spark";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { FollowRow } from "@/features/dashboard/follow-up";
import { StatusRing, personLine } from "./attendance-today-sections";
import { attendanceListHref } from "./status-meta";
import { hasPartialLeave, type TodayStatus } from "./status-rules";
import type { TodayAttendance } from "./types";

interface Props {
  data: TodayAttendance;
  /** Department filter, carried into every link. */
  departmentIds: string[];
}

/** The last days of each number, oldest first, for the small trend line in each tile. */
export interface HeroTrend {
  late: number[];
  absent: number[];
  leave: number[];
  present: number[];
}

interface HeroProps extends Props {
  /** The news ticker; shown inside the hero in both layouts. */
  ticker?: ReactNode;
  trend?: HeroTrend;
}

const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

/** One translucent tile on the hero: status, count, a short line; opens that status's list. */
/** Each count has its own status colour on the icon chip, so late, absent, leave and on time read apart at a glance (the word stays beside it). */
const TILE_TONE = {
  late: "bg-status-late-bg text-status-late-fg ring-status-late-border",
  absent: "bg-status-absent-bg text-status-absent-fg ring-status-absent-border",
  leave: "bg-status-leave-bg text-status-leave-fg ring-status-leave-border",
  normal: "bg-status-normal-bg text-status-normal-fg ring-status-normal-border",
} as const;

/** What each colour in the status ring means: the same mark and colour as the tile below, so the ring is not read by colour alone. */
const RING_LEGEND: { status: TodayStatus; tone: keyof typeof TILE_TONE; label: string; icon: ComponentType<GvIconProps> }[] = [
  { status: "NORMAL", tone: "normal", label: "ตรงเวลา", icon: GvCheckinIcon },
  { status: "LATE", tone: "late", label: "มาสาย", icon: GvLateIcon },
  { status: "ABSENT", tone: "absent", label: "ขาดงาน", icon: GvAbsentIcon },
  { status: "ON_LEAVE", tone: "leave", label: "ลางาน", icon: GvLeaveIcon },
];

function GlassTile({
  href,
  icon: Icon,
  tone,
  label,
  value,
  unit,
  line,
  bar,
  spark,
  i,
}: {
  href: string;
  icon: ComponentType<GvIconProps>;
  tone: keyof typeof TILE_TONE;
  label: string;
  value: number;
  unit: string;
  line?: string;
  bar?: number;
  /** The last days of this number; drawn as a small line at the bottom of the tile. */
  spark?: number[];
  i: number;
}) {
  return (
    <Link href={href} className="gv-glass gv-rise block px-4 py-3.5" style={{ "--i": i + 1 } as React.CSSProperties}>
      <span className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
        <span className={`flex size-8 items-center justify-center rounded-lg ring-1 ring-inset ${TILE_TONE[tone]}`}>
          <Icon className="size-5" aria-hidden="true" />
        </span>
        {label}
      </span>
      <span className="mt-1.5 block text-[30px] leading-tight font-bold tabular-nums">
        <CountUp value={value} />
        <span className="ml-1 text-xs font-medium text-foreground">{unit}</span>
      </span>
      {bar !== undefined && (
        <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <span className="gv-grow block h-full rounded-full bg-[var(--on-hero-accent)]" style={{ width: `${bar}%` }} />
        </span>
      )}
      {line && <span className="mt-1 block text-xs text-foreground">{line}</span>}
      {spark && spark.length > 1 && <MiniSpark values={spark} className="mt-1 h-6 w-full text-foreground" />}
    </Link>
  );
}

/**
 * Dashboard hero (dashboard-v3-mock.html): today's attendance on the dark
 * teal surface — title, scanned x of y, the status ring and a jump to the
 * follow-up list on the left; four glass tiles (late, absent, leave, on time)
 * on the right, each opening its list.
 */
export function AttendanceHero({ data, departmentIds, ticker, trend }: HeroProps) {
  const { counts, total, scanned } = data;
  const late = data.people.filter((p) => p.status === "LATE");
  const worstLate = late.reduce((m, p) => Math.max(m, p.lateMinutes ?? 0), 0);
  const follow = counts.ABSENT + counts.LATE;
  const partialLeave = data.people.filter(hasPartialLeave).length;
  const open = data.isWorkingDay && total > 0;

  // Nothing to count today (a weekend or holiday, or nobody uses the app in this scope):
  // one slim line instead of a tall empty banner (owner, 14 Nov 2026: "โล่งเกินจำเป็น").
  if (!open) {
    return (
      <section aria-label="การเข้างานวันนี้" className="gv-hero gv-rise flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
        <span className="flex size-9 items-center justify-center rounded-lg border border-border bg-muted">
          <Clock className="size-[18px]" aria-hidden="true" />
        </span>
        <span className="min-w-0 basis-52">
          <b className="block text-[16px] leading-snug">การเข้างานวันนี้</b>
          <span className="block text-sm leading-snug text-foreground">
            {data.weekendActivity && data.weekendActivity.scanned + data.weekendActivity.onLeave > 0 ? (
              <>
                {data.nonWorkingReason ?? "วันหยุด"} — ไม่นับขาดงาน แต่มีคนลงเวลาเข้างานแล้ว{" "}
                <b className="tabular-nums">{data.weekendActivity.scanned}</b> คน สาย{" "}
                <b className="tabular-nums">{data.weekendActivity.late}</b> คน ลา{" "}
                <b className="tabular-nums">{data.weekendActivity.onLeave}</b> คน
              </>
            ) : !data.isWorkingDay ? (
              <>วันนี้ไม่ใช่วันทำงาน ({data.nonWorkingReason}) จึงไม่นับขาดงาน</>
            ) : (
              <>ยังไม่มีพนักงานที่ใช้ลงเวลาเข้างานในแอปในขอบเขตที่เลือก</>
            )}
          </span>
        </span>
        {ticker ? <div className="order-last min-w-0 basis-full lg:order-none lg:flex-1 lg:basis-0">{ticker}</div> : <span className="flex-1" />}
        <Link
          href="/reports?view=attendance_daily"
          className="inline-flex min-h-10 items-center rounded-sm border border-border bg-card px-4 text-[13px] font-semibold hover:bg-accent"
        >
          ดูประวัติการเข้างาน ›
        </Link>
      </section>
    );
  }

  return (
    <section aria-label="การเข้างานวันนี้" className="gv-hero gv-rise grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <span className="flex size-11 items-center justify-center rounded-lg border border-border bg-muted">
            <Clock className="size-[22px]" aria-hidden="true" />
          </span>
          <span className="rounded-sm bg-[#fde047] px-2.5 py-0.5 text-xs font-bold text-[#3f2d00]">ข้อมูล ณ {data.asOf} น.</span>
        </div>
        <h2 className="mt-4 text-[30px] leading-snug font-bold">การเข้างานวันนี้</h2>
        <p className="mt-1 text-[13.5px] text-foreground">
          {total === 0 ? (
            <>ยังไม่มีพนักงานที่ใช้ลงเวลาเข้างานในแอปในขอบเขตที่เลือก</>
          ) : (
            <>
              ลงเวลาเข้างานแล้ว <b className="tabular-nums">{scanned}</b> จาก <b className="tabular-nums">{total}</b> คน
              {data.notChecked > 0 && <> · ไม่นับ {data.notChecked} คนที่ไม่ได้ลงเวลาในแอป</>}
            </>
          )}
        </p>
        {open && (
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <div className="gv-rise" style={{ "--i": 1 } as React.CSSProperties}>
              <StatusRing counts={counts} total={total} scanned={scanned} />
            </div>
            <ul className="gv-rise grid gap-1.5" style={{ "--i": 2 } as React.CSSProperties} aria-label="สีในวงกลม">
              {RING_LEGEND.map((l) => (
                <li key={l.status} className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                  <span className={`flex size-6 items-center justify-center rounded-lg ring-1 ring-inset ${TILE_TONE[l.tone]}`}>
                    <l.icon className="size-4" aria-hidden="true" />
                  </span>
                  {l.label}
                  <span className="tabular-nums">{counts[l.status]}</span>
                </li>
              ))}
            </ul>
            {follow > 0 ? (
              <a
                href="#follow-up"
                className="inline-flex min-h-11 items-center gap-2 rounded-sm bg-white px-4 text-[13.5px] font-bold text-[#b91c1c]  transition-transform hover:-translate-y-px motion-reduce:transition-none"
              >
                <TriangleAlert className="size-4" aria-hidden="true" />
                วันนี้มี {follow} คนขาดหรือสาย
                <ArrowDown className="size-4" aria-hidden="true" />
              </a>
            ) : (
              <span className="inline-flex min-h-11 items-center gap-2 rounded-sm bg-[var(--on-hero-accent)] px-4 text-[13.5px] font-bold text-[var(--on-hero-accent-fg)]">
                <Check className="size-4" aria-hidden="true" />
                ยังไม่มีคนขาดหรือสาย
              </span>
            )}
          </div>
        )}
      </div>

      {open ? (
        <div className="grid grid-cols-2 gap-3 self-center">
          <GlassTile
            i={0}
            href={attendanceListHref("LATE", departmentIds)}
            icon={GvLateIcon}
            tone="late"
            label="มาสาย"
            value={counts.LATE}
            unit="คน"
            line={counts.LATE > 0 ? `สายสุด ${worstLate} นาที` : "ยังไม่มีคนมาสาย"}
            spark={trend?.late}
          />
          <GlassTile
            i={1}
            href={attendanceListHref("ABSENT", departmentIds)}
            icon={GvAbsentIcon}
            tone="absent"
            label="ขาดงาน"
            value={counts.ABSENT}
            unit="คน"
            line="เลยเวลาเข้างานแล้ว ยังไม่ลงเวลาเข้างาน"
            spark={trend?.absent}
          />
          <GlassTile
            i={2}
            href={attendanceListHref("ON_LEAVE", departmentIds)}
            icon={GvLeaveIcon}
            tone="leave"
            label="ลางาน"
            value={counts.ON_LEAVE + partialLeave}
            unit="คน"
            line={partialLeave > 0 ? `รวมลาบางช่วง ${partialLeave} คน (ชั่วโมงหรือครึ่งวัน)` : "ลาที่อนุมัติแล้วทั้งวันหรือครึ่งวัน"}
            spark={trend?.leave}
          />
          <GlassTile
            i={3}
            href={attendanceListHref("NORMAL", departmentIds)}
            icon={GvCheckinIcon}
            tone="normal"
            label="มาตรงเวลา"
            value={counts.NORMAL}
            unit={`คน · ${pct(counts.NORMAL, total)}%`}
            bar={pct(counts.NORMAL, total)}
            line={counts.NOT_YET > 0 ? `ยังไม่ถึงเวลาเข้างาน ${counts.NOT_YET} คน` : undefined}
            spark={trend?.present}
          />
        </div>
      ) : (
        <div className="gv-glass self-center px-5 py-6 text-sm text-foreground">
          ดูประวัติการเข้างานย้อนหลังได้ที่เมนูเวลาทำงาน
        </div>
      )}
      {ticker && <div className="min-w-0 lg:col-span-2">{ticker}</div>}
    </section>
  );
}

const LIVE_ROWS: { status: TodayStatus; icon: ComponentType<GvIconProps>; title: string; tone: "bad" | "warn"; tag: string; order: number; empty: string }[] = [
  { status: "ABSENT", icon: GvAbsentIcon, title: "ขาดงาน", tone: "bad", tag: "ต้องโทรตาม", order: 1, empty: "ยังไม่ลงเวลาเข้างานและไม่มีใบลา" },
  { status: "LATE", icon: GvLateIcon, title: "มาสาย", tone: "warn", tag: "สายวันนี้", order: 2, empty: "วันนี้ยังไม่มีคนมาสาย" },
];

/** The two live rows (absent, late) at the top of "ต้องตามวันนี้"; they refresh with the hero. */
export function AttendanceFollowRows({ data, departmentIds }: Props) {
  const open = data.isWorkingDay && data.total > 0;
  const softLate = !data.isWorkingDay && (data.weekendActivity?.late ?? 0) > 0;
  return (
    <>
      {LIVE_ROWS.map((r) => {
        const show = r.status === "LATE" ? open || softLate : open;
        const all = show ? data.people.filter((p) => p.status === r.status) : [];
        const sorted = [...all].sort((a, b) =>
          r.status === "LATE"
            ? (b.lateMinutes ?? 0) - (a.lateMinutes ?? 0)
            : a.shiftStart.localeCompare(b.shiftStart) || a.name.localeCompare(b.name, "th"),
        );
        const names = [...new Set(sorted.map((p) => p.name))];
        const worst = sorted[0]?.lateMinutes ?? 0;
        const sub = r.status === "LATE" ? `สายสุด ${worst} นาที · ${names[0] ?? ""}` : `ยังไม่ลงเวลาเข้างานและไม่มีใบลา · ${names[0] ?? ""}`;
        return (
          <FollowRow
            key={r.status}
            icon={r.icon}
            title={r.title}
            sub={sub}
            count={all.length}
            unit="คน"
            tone={r.tone}
            tag={r.tag}
            order={r.order}
            people={sorted.map((p) => ({ id: p.employeeId, name: p.name, avatarUrl: p.avatarUrl, gender: p.gender }))}
            link={{ href: attendanceListHref(r.status, departmentIds), label: `ดูทั้งหมด ${all.length} คน` }}
          >
            <ul>
              {sorted.slice(0, 5).map((p) => (
                <li key={p.employeeId} className="gv-row -mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5">
                  <PersonAvatar name={p.name} gender={p.gender} seed={p.employeeId} src={p.avatarUrl} />
                  <span className="min-w-0">
                    <span className="block text-[13px] leading-snug font-semibold break-words text-foreground">{p.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {p.department} · {personLine(p, r.status)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </FollowRow>
        );
      })}
    </>
  );
}
