import Link from "next/link";
import type { ComponentType } from "react";
import { ArrowRight, CalendarClock, CheckCircle2 } from "lucide-react";
import { GvApprovalsIcon, GvCorrectionIcon, GvExpenseIcon, GvIconTile, GvLeaveIcon, GvOtIcon, GvWorkflowIcon, type GvIconProps } from "@/components/shared/gv-icons";
import { FollowRow } from "./follow-up";
import type { DashboardActions } from "./service";
import { APPROVAL_HREF, MY_REQUESTS_HREF, approvalsHref } from "./approval-links";

interface ApprovalTile {
  key: keyof DashboardActions["approvals"];
  label: string;
  href: string;
  icon: ComponentType<GvIconProps>;
}

const TILES: ApprovalTile[] = [
  // Leave/OT overview pages are team history; these links must open the approve queue.
  { key: "leave", label: "การลา", href: "/leave?view=approvals", icon: GvLeaveIcon },
  { key: "overtime", label: "OT", href: "/overtime?view=overview", icon: GvOtIcon },
  { key: "correction", label: "ขอแก้เวลา", href: "/attendance/corrections?tab=approvals", icon: GvCorrectionIcon },
  { key: "expense", label: "เบิกจ่าย", href: APPROVAL_HREF.expense, icon: GvExpenseIcon },
  { key: "loan", label: "กู้เงินบริษัท", href: APPROVAL_HREF.loan, icon: GvExpenseIcon },
  { key: "workflow", label: "คำขออนุมัติอื่นๆ", href: APPROVAL_HREF.workflow, icon: GvWorkflowIcon },
  { key: "shiftSwap", label: "สลับกะ", href: APPROVAL_HREF.shiftSwap, icon: GvWorkflowIcon },
];

/** The card's own "ไปอนุมัติ" link: the page of the only kind waiting, else the first kind listed (each row links to its own page). */
function goApproveHref(data: DashboardActions, tiles: ApprovalTile[]): string {
  const href = approvalsHref(data.approvals);
  return href === "/dashboard/follow-up" ? (tiles[0]?.href ?? APPROVAL_HREF.requests) : href;
}

/**
 * "รอคุณอนุมัติ": a white card with the total up front, one row per approval
 * type that has something pending, and a single CTA into the first one. The
 * personal line (today's shift, my own pending requests) sits in the footer.
 */
export function ActionCenter({ data }: { data: DashboardActions }) {
  const tiles = TILES.filter((t) => data.approvals[t.key] > 0);
  const totalApprovals = tiles.reduce((sum, t) => sum + data.approvals[t.key], 0);
  const showPersonal = !!data.shiftToday || data.myPending > 0;

  return (
    <section
      aria-label="รอคุณอนุมัติ"
      className="gv-lift flex flex-col rounded-lg border border-border bg-card "
    >
      <div className="flex items-center gap-2 px-4 pt-3.5">
        <h3 className="text-base font-semibold">คำขอทั้งหมด</h3>
      </div>

      {tiles.length === 0 ? (
        <p className="flex items-center gap-2 px-4 pt-2 pb-4 text-sm text-muted-foreground">
          <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
          ไม่มีคำขอรอคุณอนุมัติ
        </p>
      ) : (
        <>
          <p className="flex items-baseline gap-1.5 px-4">
            <span className="text-[30px] leading-tight font-bold text-primary tabular-nums">{totalApprovals}</span>
            <span className="text-sm text-muted-foreground">รายการ</span>
          </p>
          <ul className="mt-1.5 px-2">
            {tiles.map((t) => {
              const Icon = t.icon;
              return (
                <li key={t.key}>
                  <Link href={t.href} className="gv-row flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm">
                    <GvIconTile icon={Icon} className="size-8 rounded-lg" iconClassName="size-5" />
                    {t.label}
                    <span className="ml-auto text-base font-semibold tabular-nums">{data.approvals[t.key]}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {(tiles.length > 0 || showPersonal) && (
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-4 py-3">
          {data.shiftToday && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarClock className="size-3.5 text-primary" aria-hidden="true" />
              กะวันนี้ <span className="font-medium text-foreground">{data.shiftToday.name}</span>
              {data.shiftToday.startTime}-{data.shiftToday.endTime}
            </span>
          )}
          {data.myPending > 0 && (
            <Link href={MY_REQUESTS_HREF} className="text-xs text-muted-foreground hover:text-foreground hover:underline">
              คำขอของฉันที่รออนุมัติ <span className="font-medium text-foreground tabular-nums">{data.myPending}</span>
            </Link>
          )}
          {tiles.length > 0 && (
            <Link
              href={goApproveHref(data, tiles)}
              className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--flip7-teal-dark)] px-3.5 text-sm font-semibold text-white  transition-colors hover:bg-primary-hover"
            >
              ไปอนุมัติ <ArrowRight className="size-3.5" strokeWidth={2.4} aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * "รอคุณอนุมัติ" as a card on the "ต้องตามวันนี้" board (owner-approved mock,
 * 14 Nov 2026), so an empty approvals box no longer leaves a bare column: with
 * nothing pending it becomes a "✓ … ไม่มีวันนี้" chip like the other cards.
 */
export function ApprovalsFollowCard({ data }: { data: DashboardActions }) {
  const tiles = TILES.filter((t) => data.approvals[t.key] > 0);
  const total = tiles.reduce((sum, t) => sum + data.approvals[t.key], 0);
  return (
    <FollowRow
      icon={GvApprovalsIcon}
      title="รอคุณอนุมัติ"
      sub="กดแต่ละประเภทเพื่อไปอนุมัติ"
      count={total}
      unit="รายการ"
      tone="bad"
      tag=""
      order={1}
      open
      link={{ href: goApproveHref(data, tiles), label: "ไปอนุมัติ" }}
    >
      <ul>
        {tiles.map((t) => {
          const Icon = t.icon;
          return (
            <li key={t.key}>
              <Link href={t.href} className="gv-row flex min-h-11 items-center gap-2.5 rounded-lg px-1 text-sm">
                <GvIconTile icon={Icon} className="size-8 rounded-lg" iconClassName="size-5" />
                {t.label}
                <span className="ml-auto text-base font-semibold tabular-nums">{data.approvals[t.key]}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </FollowRow>
  );
}

/** Today's shift and my own requests still waiting: the personal footer the approvals box used to carry. */
export function MyWorkLine({ data }: { data: DashboardActions }) {
  if (!data.shiftToday && data.myPending === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {data.shiftToday && (
        <span className="inline-flex items-center gap-1.5">
          <CalendarClock className="size-4 text-primary" aria-hidden="true" />
          กะวันนี้ <span className="font-medium text-foreground">{data.shiftToday.name}</span>
          {data.shiftToday.startTime}-{data.shiftToday.endTime}
        </span>
      )}
      {data.myPending > 0 && (
        <Link href={MY_REQUESTS_HREF} className="inline-flex min-h-9 items-center hover:text-foreground hover:underline">
          คำขอของฉันที่รออนุมัติ <span className="ml-1 font-medium text-foreground tabular-nums">{data.myPending}</span>
        </Link>
      )}
    </p>
  );
}
