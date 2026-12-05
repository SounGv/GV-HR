import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock3, UserRound } from "lucide-react";

import { requirePagePermission } from "@/lib/auth/page-guard";
import { can, canAny } from "@/lib/auth/rbac";
import { AppError } from "@/lib/api/errors";
import { NoAccessRequest } from "@/components/shared/no-access-request";
import { PageHeaderBar } from "@/components/shared/page-header-bar";
import { PersonFace } from "@/components/shared/person-face";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, displayName } from "@/lib/format";
import { getOvertime } from "@/features/overtime/service";
import { otTimeRangeLabel } from "@/features/overtime/calc";
import { OvertimeDecideActions } from "@/features/overtime/decide-actions";
import { ReasonCard, DecisionNoteCard } from "@/features/overtime/edit-note-actions";
import { LeaveStatusBadge } from "@/features/leave/labels";

export const metadata: Metadata = { title: "รายละเอียดคำขอ OT" };

export default async function OvertimeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePagePermission("overtime:read");
  const { id } = await params;

  const request = await getOvertime(session.companyId, session, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) return null;
    throw e;
  });
  // Reached from an old link or a notification for someone else's request: say so plainly, not an error page.
  if (!request) return <NoAccessRequest what="คำขอ OT" listHref="/overtime" listLabel="กลับไปรายการ OT" />;

  const employeeName = displayName(request.employee);

  // Mirrors decideOvertime's own authorization exactly (isManager || HR-
  // level, never your own request) — this just decides whether to show the
  // buttons; the service still re-checks everything server-side on submit.
  const isManager = request.employee.managerId === session.employeeId;
  const isHrLevel = session.perms.includes("*") || session.perms.includes("overtime:approve");
  const isOwnRequest = request.employee.id === session.employeeId;
  // The decide route also needs overtime:approve or overtime:manage; a manager on file without it gets 403.
  const passesRoute = canAny(session.perms, ["overtime:approve", "overtime:manage"]);
  const canDecide = request.status === "PENDING" && !isOwnRequest && passesRoute && (isManager || can(session.perms, "overtime:approve"));
  // No status restriction — see updateOvertimeReason's own comment for why
  // (descriptive text only, and a manager needs to fix the generic
  // system-written reason on auto-approved reconciliation records too).
  const canEditReason = isOwnRequest || isManager || isHrLevel;
  const canEditNote = (isManager || isHrLevel) && (request.status === "APPROVED" || request.status === "REJECTED");

  return (
    <div className="space-y-6">
      <PageHeaderBar
        breadcrumbs={[{ label: "OT", href: "/overtime" }, { label: employeeName }]}
        backHref="/overtime"
        leading={<PersonFace employeeId={request.employee.id} name={employeeName} />}
        title={employeeName}
        description={`${request.employee.employeeCode} · ${request.hours} ชั่วโมง`}
        status={<LeaveStatusBadge status={request.status} />}
        actions={
          <div className="flex items-center gap-3">
            <OvertimeDecideActions id={request.id} show={canDecide} currentMultiplier={request.multiplier} />
            <Link href="/overtime" className="text-sm text-muted-foreground hover:text-foreground">
              กลับรายการ
            </Link>
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">รายละเอียดคำขอ OT</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <InfoRow icon={UserRound} label="พนักงาน" value={employeeName} />
            <InfoRow icon={Clock3} label="วันที่" value={formatDate(request.date)} />
            <InfoRow label="ช่วงเวลา" value={otTimeRangeLabel(request.startTime, request.endTime)} />
            <InfoRow label="ชั่วโมง" value={`${request.hours} ชั่วโมง`} />
            <InfoRow label="อัตรา" value={request.multiplier >= 2 ? `ทำงานวันหยุด ${request.multiplier} เท่า` : `OT วันทำงาน ${request.multiplier} เท่า`} />
            <InfoRow label="คูณ" value={`${request.multiplier}x`} />
          </div>
          <div className="rounded-lg border border-border bg-muted/40 p-3">
            <ReasonCard id={request.id} reason={request.reason ?? ""} canEdit={canEditReason} />
          </div>
          {(request.decisionNote || canEditNote) && (
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <DecisionNoteCard id={request.id} note={request.decisionNote ?? ""} canEdit={canEditNote} />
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
