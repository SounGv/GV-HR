import Link from "next/link";
import { GvLeaveIcon, GvProbationIcon } from "@/components/shared/gv-icons";
import { FollowRow, FollowRowFailed } from "@/features/dashboard/follow-up";
import { PersonAvatar } from "@/components/shared/person-avatar";

import { STATUS_META } from "@/features/attendance-status/status-meta";
import { ProbationRoundButton } from "@/features/appraisal-round/probation-round-button";
import { can } from "@/lib/auth/rbac";
import type { AccessClaims } from "@/lib/auth/jwt";
import { cn } from "@/lib/utils";
import {
  loadProbationDue,
  loadUpcomingLeaves,
  type LeavePerson,
  type ProbationDue,
  type UpcomingLeaves,
} from "./service";
import { LEAVE_LOOKAHEAD_DAYS } from "./rules";

/** "2026-10-06" → "6 ต.ค." The ISO strings are Bangkok calendar days, so format them in UTC. */
const fmtDay = (iso: string) =>
  new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

function leaveWhen(p: LeavePerson): string {
  const range = p.startIso === p.endIso ? fmtDay(p.startIso) : `${fmtDay(p.startIso)} ถึง ${fmtDay(p.endIso)}`;
  if (p.hours != null) return `${range} · ${p.hours} ชม.`;
  return p.halfDay ? `${range} · ครึ่งวัน` : range;
}

function LeaveGroup({ title, people, empty }: { title: string; people: LeavePerson[]; empty: string }) {
  return (
    <section aria-label={title} className="space-y-1">
      <h3 className="text-sm font-semibold text-foreground">
        {title} <span className="tabular-nums">({people.length})</span>
      </h3>
      {people.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {people.map((p) => (
            <li key={p.requestId} className="gv-row -mx-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg px-2 py-2">
              <span className="flex min-w-0 items-center gap-2.5">
                <PersonAvatar name={p.name} gender={p.gender} seed={p.employeeId} src={p.avatarUrl} className="size-8" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold break-words text-foreground">{p.name}</span>
                  <span className="block text-sm text-muted-foreground">{p.department}</span>
                </span>
              </span>
              <span className="flex flex-col items-end gap-0.5 text-right">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs font-semibold",
                    STATUS_META.ON_LEAVE.surface,
                  )}
                >
                  {p.typeLabel}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">{leaveWhen(p)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** "ต้องตามวันนี้" row: approved leave today and in the next few days; opens to both lists. */
export function UpcomingLeavesCard({ data }: { data: UpcomingLeaves }) {
  const count = data.today.length + data.soon.length;
  return (
    <FollowRow
      icon={GvLeaveIcon}
      title={`คนลา วันนี้ถึงอีก ${data.lookaheadDays} วัน`}
      sub={`วันนี้ ${data.today.length} คน อีก ${data.lookaheadDays} วัน ${data.soon.length} คน`}
      people={[
        ...data.today.map((p) => ({ key: p.requestId, id: p.employeeId, name: p.name, avatarUrl: p.avatarUrl, gender: p.gender, sub: p.department, when: "วันนี้" })),
        ...data.soon.map((p) => ({ key: p.requestId, id: p.employeeId, name: p.name, avatarUrl: p.avatarUrl, gender: p.gender, sub: p.department, when: fmtDay(p.startIso) })),
      ]}
      count={count}
      unit="คน"
      tone="info"
      tag="ดูก่อนจัดกะ"
      order={6}
      link={{ href: "/leave?view=overview", label: "ดูคำขอลาทั้งหมด" }}
    >
      <div className="space-y-4">
        <LeaveGroup title="ลาวันนี้" people={data.today} empty="วันนี้ยังไม่มีคนลา" />
        <LeaveGroup title={`เริ่มลาภายใน ${data.lookaheadDays} วัน`} people={data.soon} empty={`อีก ${data.lookaheadDays} วันยังไม่มีใครลา`} />
      </div>
    </FollowRow>
  );
}

/** "ต้องตามวันนี้" row: people whose probation ends soon; opens to the names and the round button. */
export function ProbationDueCard({ data, canCreateRound = false }: { data: ProbationDue; canCreateRound?: boolean }) {
  const missing = data.total - data.known;
  const soonest = data.people.reduce<number | null>((m, p) => (m === null || p.daysLeft < m ? p.daysLeft : m), null);
  return (
    <FollowRow
      icon={GvProbationIcon}
      title="ครบทดลองงาน"
      sub="ประเมินให้เสร็จก่อนวันที่ 120"
      people={[...data.people]
        .sort((a, b) => a.daysLeft - b.daysLeft)
        .map((p) => ({
          key: p.employeeId,
          id: p.employeeId,
          name: p.name,
          avatarUrl: p.avatarUrl,
          gender: p.gender,
          sub: p.department,
          when: p.daysLeft === 0 ? "ครบวันนี้" : `อีก ${p.daysLeft} วัน`,
        }))}
      count={data.people.length}
      unit="คน"
      tone={soonest !== null && soonest <= 7 ? "bad" : "warn"}
      tag={soonest === 0 ? "ครบวันนี้" : `ใกล้สุดอีก ${soonest} วัน`}
      order={3}
      detailsLabel="ดูรายละเอียดและประเมิน"
    >
      <div className="space-y-3">
        {data.people.length === 0 ? (
          <p className="text-sm text-muted-foreground">ไม่มีใครครบทดลองงานภายใน {data.windowDays} วัน</p>
        ) : (
          <ul className="divide-y divide-border">
            {data.people.map((p) => (
              <li key={p.employeeId}>
                <Link
                  href={`/employees/${p.employeeId}`}
                  className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 hover:bg-muted/50"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <PersonAvatar name={p.name} gender={p.gender} seed={p.employeeId} src={p.avatarUrl} className="size-8" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold break-words text-foreground">{p.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {p.department} · ครบ {fmtDay(p.deadlineIso)}
                        {p.source === "day120" ? " (วันที่ 120)" : ""}
                      </span>
                    </span>
                  </span>
                  <span
                    className={cn(
                      "inline-flex rounded-sm border px-2.5 py-0.5 text-xs font-semibold tabular-nums",
                      p.daysLeft <= 7 ? STATUS_META.LATE.surface : "border-border bg-card text-foreground",
                    )}
                  >
                    {p.daysLeft === 0 ? "ครบวันนี้" : `อีก ${p.daysLeft} วัน`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {canCreateRound && data.people.length > 0 && <ProbationRoundButton />}
        {missing > 0 && (
          <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            ตรวจได้ {data.known} จาก {data.total} คน อีก {missing} คนยังไม่มีวันเริ่มงานหรือวันสิ้นสุดทดลองงานในระบบ
            รายการนี้จึงยังไม่นับคนกลุ่มนี้ (เพิ่มได้ที่หน้าข้อมูลพนักงาน)
          </p>
        )}
      </div>
    </FollowRow>
  );
}

/** Async wrappers for `<Suspense>`: each card loads and fails on its own, so one slow or broken query never blanks the dashboard. */
export async function UpcomingLeavesSection({ companyId, session }: { companyId: string; session: AccessClaims }) {
  try {
    return <UpcomingLeavesCard data={await loadUpcomingLeaves(companyId, session)} />;
  } catch {
    return <FollowRowFailed icon={GvLeaveIcon} title={`คนลา วันนี้ถึงอีก ${LEAVE_LOOKAHEAD_DAYS} วัน`} what="รายชื่อคนลา" order={6} />;
  }
}

export async function ProbationDueSection({ companyId, session }: { companyId: string; session: AccessClaims }) {
  try {
    return <ProbationDueCard data={await loadProbationDue(companyId, session)} canCreateRound={can(session.perms, "campaign:create")} />;
  } catch {
    return <FollowRowFailed icon={GvProbationIcon} title="ครบทดลองงาน" what="รายชื่อคนใกล้ครบทดลองงาน" order={3} />;
  }
}
