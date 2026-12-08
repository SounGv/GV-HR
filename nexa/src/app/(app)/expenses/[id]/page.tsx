import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, Coins, FileText, UserRound } from "lucide-react";

import { requirePagePermission } from "@/lib/auth/page-guard";
import { sessionCan } from "@/lib/auth/rbac";
import { AppError } from "@/lib/api/errors";
import { PageHeaderBar } from "@/components/shared/page-header-bar";
import { PersonFace } from "@/components/shared/person-face";
import { AttachmentLink } from "@/components/shared/attachment-link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency, formatDate, displayName } from "@/lib/format";
import { getExpense } from "@/features/expense/service";
import { EXPENSE_CATEGORY_LABEL, ExpenseStatusBadge } from "@/features/expense/labels";
import { ExpenseDetailActions } from "@/features/expense/expense-detail-actions";

export const metadata: Metadata = { title: "รายละเอียดรายการเบิกจ่าย" };

export default async function ExpenseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePagePermission("expense:read");
  const { id } = await params;

  const claim = await getExpense(session.companyId, session, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });

  const employeeName = displayName(claim.employee);
  // Same rules as /api/expenses/[id]/decide and /pay: the route asks for expense:approve, the service takes PENDING
  // (decide) or APPROVED (pay), and nobody approves their own claim.
  const canApprove = sessionCan(session, "expense:approve");
  const own = !!session.employeeId && claim.employee.id === session.employeeId;
  const canDecide = canApprove && claim.status === "PENDING" && !own;
  const canPay = canApprove && claim.status === "APPROVED" && !own;

  return (
    <div className="space-y-6">
      <PageHeaderBar
        breadcrumbs={[{ label: "เบิกจ่าย", href: "/expenses" }, { label: claim.title }]}
        backHref="/expenses"
        leading={<PersonFace employeeId={claim.employee.id} name={employeeName} />}
        title={claim.title}
        description={`${claim.employee.employeeCode} · ${EXPENSE_CATEGORY_LABEL[claim.category]}`}
        status={<ExpenseStatusBadge status={claim.status} />}
        actions={
          <>
            <Link href="/expenses" className="text-sm text-muted-foreground hover:text-foreground">
              กลับรายการ
            </Link>
            <ExpenseDetailActions
              claimId={claim.id}
              summary={`${employeeName} · ${claim.title} · ${formatCurrency(Number(claim.amount))}`}
              canDecide={canDecide}
              canPay={canPay}
            />
          </>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">รายละเอียดรายการเบิกจ่าย</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <InfoRow icon={UserRound} label="พนักงาน" value={employeeName} />
            <InfoRow icon={CalendarDays} label="วันที่เบิก" value={formatDate(claim.expenseDate)} />
            <InfoRow icon={Coins} label="จำนวน" value={formatCurrency(Number(claim.amount))} />
            <InfoRow label="หมวดหมู่" value={EXPENSE_CATEGORY_LABEL[claim.category]} />
            {claim.hospitalName && <InfoRow label="โรงพยาบาล / คลินิก" value={claim.hospitalName} />}
            {claim.sickLeaveRequestId && (
              <InfoRow
                label="ใบลาป่วยที่อ้างอิง"
                value={
                  <Link href={`/leave/${claim.sickLeaveRequestId}`} className="text-primary hover:underline">
                    ดูใบลาป่วย
                  </Link>
                }
              />
            )}
          </div>
          <div className="rounded-lg border border-border bg-muted/40 p-3">
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <FileText className="size-4" /> รายละเอียด
            </div>
            <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{claim.description || "—"}</p>
          </div>
          {claim.receiptUrl && (
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="mb-2 text-sm font-medium text-foreground">ใบเสร็จ</p>
              <ReceiptPreview url={claim.receiptUrl} />
            </div>
          )}
          {claim.decisionNote && (
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="text-sm font-medium text-foreground">หมายเหตุการพิจารณา</p>
              <p className="mt-2 text-sm text-muted-foreground">{claim.decisionNote}</p>
            </div>
          )}
          <p className="text-xs text-muted-foreground">สร้างเมื่อ {formatDate(claim.createdAt)}</p>
        </CardContent>
      </Card>
    </div>
  );
}

function isImageReceipt(url: string): boolean {
  if (/^data:image\//i.test(url)) return true;
  if (/^https?:\/\//i.test(url)) return /\.(png|jpe?g|webp|gif|heic|heif)(\?|$)/i.test(url);
  return false;
}

function ReceiptPreview({ url }: { url: string }) {
  if (isImageReceipt(url)) {
    return (
      <AttachmentLink url={url}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="ใบเสร็จ" className="max-h-64 rounded-md border border-border object-contain" />
      </AttachmentLink>
    );
  }
  return (
    <AttachmentLink url={url} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary hover:underline">
      <FileText className="size-4" /> เปิดไฟล์ใบเสร็จ
    </AttachmentLink>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon?: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode }) {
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
