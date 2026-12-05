import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, Clock3, FileText, UserRound } from "lucide-react";

import { requirePagePermission } from "@/lib/auth/page-guard";
import { can, canAny } from "@/lib/auth/rbac";
import { AppError } from "@/lib/api/errors";
import { NoAccessRequest } from "@/components/shared/no-access-request";
import { PageHeaderBar } from "@/components/shared/page-header-bar";
import { PersonFace } from "@/components/shared/person-face";
import { AttachmentLink } from "@/components/shared/attachment-link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, displayName } from "@/lib/format";
import { getLeave } from "@/features/leave/service";
import { LeaveDecideActions, LeaveHrCancelAction } from "@/features/leave/decide-actions";
import { deductsBalance } from "@/features/leave/days";
import { LEAVE_TYPE_LABEL, LeaveStatusBadge, HALF_DAY_PERIOD_LABEL } from "@/features/leave/labels";

export const metadata: Metadata = { title: "รายละเอียดคำขอลา" };

export default async function LeaveDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePagePermission("leave:read");
  const { id } = await params;

  const request = await getLeave(session.companyId, session, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) return null;
    throw e;
  });
  // Reached from an old link or a notification for someone else's request: say so plainly, not an error page.
  if (!request) return <NoAccessRequest what="คำขอลา" listHref="/leave" listLabel="กลับไปประวัติการลา" />;

  const employeeName = displayName(request.employee);
  const isHourly = request.unit === "HOUR";
  const rangeValue = isHourly
    ? `${formatDate(request.startDate)} (${request.startTime}–${request.endTime})`
    : `${formatDate(request.startDate)} - ${formatDate(request.endDate)}`;
  // A half-day request's "0.5 วัน" alone doesn't say which half — the
  // approver needs morning vs. afternoon, not just the count (older requests
  // from before halfDayPeriod existed fall back to a plain "ครึ่งวัน").
  const amountValue = isHourly
    ? `${request.hours} ชม.`
    : request.halfDay
      ? `ครึ่งวัน${request.halfDayPeriod ? ` (${HALF_DAY_PERIOD_LABEL[request.halfDayPeriod]})` : ""}`
      : `${request.days} วัน`;

  // Mirrors the decide route and decideLeave exactly: the route needs leave:approve or leave:manage,
  // then the service needs the requester's manager or HR-level, never your own request. A manager on
  // file without leave:manage would only get 403, so no buttons for them. The service still re-checks.
  const isManager = request.employee.managerId === session.employeeId;
  const isHrLevel = can(session.perms, "leave:approve");
  const isOwnRequest = request.employee.id === session.employeeId;
  const passesRoute = canAny(session.perms, ["leave:approve", "leave:manage"]);
  const canDecide = request.status === "PENDING" && !isOwnRequest && passesRoute && (isManager || isHrLevel);
  // HR cancels someone else's approved leave (cancelLeave's leaveCancelProblem: HR-level = leave:approve, any APPROVED
  // leave). Your own leave follows the employee rule on the list, so not here. The cancel route lets leave:approve in.
  const canHrCancel = request.status === "APPROVED" && !isOwnRequest && isHrLevel;

  return (
    <div className="space-y-6">
      <PageHeaderBar
        breadcrumbs={[{ label: "การลา", href: "/leave" }, { label: employeeName }]}
        backHref="/leave"
        leading={<PersonFace employeeId={request.employee.id} name={employeeName} />}
        title={employeeName}
        description={`${request.employee.employeeCode} · ${LEAVE_TYPE_LABEL[request.type]}`}
        status={<LeaveStatusBadge status={request.status} />}
        actions={
          <div className="flex items-center gap-3">
            <LeaveDecideActions id={request.id} show={canDecide} />
            <LeaveHrCancelAction
              id={request.id}
              employeeName={employeeName}
              givesDaysBack={deductsBalance(request.type)}
              show={canHrCancel}
            />
            <Link href="/leave" className="text-sm text-muted-foreground hover:text-foreground">
              กลับรายการ
            </Link>
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">รายละเอียดคำขอลา</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <InfoRow icon={UserRound} label="พนักงาน" value={employeeName} />
            <InfoRow icon={CalendarDays} label="ช่วงวันที่" value={rangeValue} />
            <InfoRow icon={Clock3} label={isHourly ? "ชั่วโมงลา" : "วันลา"} value={amountValue} />
            <InfoRow label="ประเภท" value={LEAVE_TYPE_LABEL[request.type]} />
          </div>
          <div className="rounded-lg border border-border bg-muted/40 p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <FileText className="size-4" /> เหตุผล
            </div>
            <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{request.reason || "—"}</p>
          </div>
          {request.attachmentUrl && (
            <AttachmentLink
              url={request.attachmentUrl}
              className="flex items-center gap-2 text-sm font-medium text-primary hover:underline"
            >
              <FileText className="size-4" /> ดูไฟล์แนบ (ใบรับรองแพทย์)
            </AttachmentLink>
          )}
          {request.decisionNote && (
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="text-sm font-medium text-foreground">คำสั่งการอนุมัติ</p>
              <p className="mt-2 text-sm text-muted-foreground">{request.decisionNote}</p>
            </div>
          )}
          <p className="text-xs text-muted-foreground">สร้างเมื่อ {formatDate(request.createdAt)}</p>
        </CardContent>
      </Card>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon?: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm">
      <span className="flex items-center gap-2 text-muted-foreground">
        {Icon && <Icon className="size-4" />}
        {label}
      </span>
      <span className="text-right font-medium text-foreground">{value}</span>
    </div>
  );
}
