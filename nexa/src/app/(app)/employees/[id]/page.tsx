import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mail, Phone, MapPin, Pencil, KeyRound, RotateCcw, Sparkle, CheckCircle2, History } from "lucide-react";

import { requirePagePermission } from "@/lib/auth/page-guard";
import { can } from "@/lib/auth/rbac";
import { isSingleBranchCompany } from "@/lib/branch-mode-server";
import { getEmployee } from "@/features/employee/service";
import { listAssetsHeldBy } from "@/features/asset/service";
import { AppError } from "@/lib/api/errors";
import { PageHeaderBar } from "@/components/shared/page-header-bar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { CharacterAvatar, characterFor } from "@/components/shared/character-avatar";
import { avatarSrc } from "@/lib/avatar";
import { EmployeeStatusBadge } from "@/features/employee/status-badge";
import { COMPENSATION_LABEL, EMPLOYMENT_LABEL, GENDER_LABEL, MARITAL_LABEL } from "@/features/employee/labels";
import { EmployeeDocumentList } from "@/features/employee-document/employee-document-list";
import { EmployeeCompetencyGapView } from "@/features/competency-matrix/employee-gap-view";
import { formatDate, formatCurrency, displayName } from "@/lib/format";

export const metadata: Metadata = { title: "รายละเอียดพนักงาน" };

export default async function EmployeeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePagePermission("employee:read");
  const { id } = await params;

  const employee = await getEmployee(session.companyId, id, session).catch((e) => {
    if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  });

  const canEdit = can(session.perms, "employee:update");
  const isHrLevelRecognition = session.perms.includes("*") || session.perms.includes("employee:update");
  const canGiveRecognition =
    can(session.perms, "recognition:create") &&
    (isHrLevelRecognition || employee.manager?.id === session.employeeId);
  const canViewEvaluationHistory =
    can(session.perms, "campaign:read") &&
    (isHrLevelRecognition || employee.manager?.id === session.employeeId || employee.id === session.employeeId);
  const canViewCompetencyGap = canViewEvaluationHistory;
  const canEditCompetencyGap = can(session.perms, "campaign:update") && isHrLevelRecognition;
  const name = displayName(employee);
  // Assets are a company-wide register, so only people who can read it (HR/admin)
  // see what this employee is holding — a manager with just employee:read does not.
  const canViewAssets = can(session.perms, "asset:read") && isHrLevelRecognition;
  const heldAssets = canViewAssets ? await listAssetsHeldBy(session.companyId, employee.id) : [];
  // One branch: no สาขา row (lib/branch-mode.ts).
  const singleBranch = await isSingleBranchCompany(session.companyId);

  return (
    <div className="space-y-6">
      <PageHeaderBar
        breadcrumbs={[{ label: "พนักงาน", href: "/employees" }, { label: name }]}
        backHref="/employees"
        title={name}
        description={`${employee.employeeCode}${employee.position?.title ? ` · ${employee.position.title}` : ""}`}
        status={<EmployeeStatusBadge status={employee.status} />}
        actions={
          canEdit || canGiveRecognition || canViewEvaluationHistory ? (
            <>
              {canViewEvaluationHistory && (
                <Button
                  variant="outline"
                  size="sm"
                  render={<Link href={`/employees/${employee.id}/evaluation-history`} />}
                >
                  <History className="size-4" /> ประวัติการประเมิน
                </Button>
              )}
              {canGiveRecognition && (
                <Button variant="outline" size="sm" render={<Link href={`/employees/${employee.id}/recognize`} />}>
                  <Sparkle className="size-4" /> ให้กำลังใจ
                </Button>
              )}
              {canEdit && (
                <>
                  {employee.userId && (
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-success/10 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-success">
                      <CheckCircle2 className="size-4" /> มีบัญชีเข้าใช้งานแล้ว
                    </span>
                  )}
                  <Button variant="outline" size="sm" render={<Link href={`/employees/${employee.id}/account`} />}>
                    {employee.userId ? (
                      <>
                        <RotateCcw className="size-4" /> แก้ไขบัญชีเข้าใช้งาน
                      </>
                    ) : (
                      <>
                        <KeyRound className="size-4" /> สร้างบัญชีเข้าใช้งาน
                      </>
                    )}
                  </Button>
                  <Button variant="outline" size="sm" render={<Link href={`/employees/${employee.id}/edit`} />}>
                    <Pencil className="size-4" /> แก้ไข
                  </Button>
                </>
              )}
            </>
          ) : undefined
        }
      />

      {/* Profile header */}
      <Card>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Avatar className="size-16">
            {employee.avatarUrl && <AvatarImage src={avatarSrc(employee.id, employee.avatarUrl) ?? undefined} alt={name} />}
            <AvatarFallback className="bg-transparent p-0">
              <CharacterAvatar character={characterFor({ gender: employee.gender ?? null })} seed={employee.id} className="size-full" />
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-foreground">{name}</h2>
              {employee.nickname && (
                <span className="text-sm text-muted-foreground">({employee.nickname})</span>
              )}
              <EmployeeStatusBadge status={employee.status} />
            </div>
            <p className="text-sm text-muted-foreground">
              {employee.employeeCode}
              {employee.position?.title && ` · ${employee.position.title}`}
              {employee.department?.name && ` · ${employee.department.name}`}
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <InfoCard title="ข้อมูลติดต่อ">
          <InfoRow icon={Mail} label="อีเมล" value={employee.email} />
          <InfoRow icon={Phone} label="เบอร์โทร" value={employee.phone} />
          <InfoRow
            icon={MapPin}
            label="ที่อยู่"
            value={
              [employee.addressLine, employee.district, employee.province, employee.postalCode]
                .filter(Boolean)
                .join(" ") || null
            }
          />
        </InfoCard>

        <InfoCard title="การจ้างงาน">
          <InfoRow label="ประเภทการจ้าง" value={EMPLOYMENT_LABEL[employee.employmentType]} />
          {!singleBranch && <InfoRow label="สาขา" value={employee.branch?.name ?? null} />}
          <InfoRow label="แผนก" value={employee.department?.name ?? null} />
          <InfoRow label="ศูนย์ต้นทุน" value={employee.costCenter?.name ?? null} />
          <InfoRow label="ตำแหน่ง" value={employee.position?.title ?? null} />
          <InfoRow
            label="หัวหน้างาน"
            value={
              employee.manager
                ? displayName(employee.manager)
                : null
            }
          />
          <InfoRow label="วันเริ่มงาน" value={formatDate(employee.hireDate)} />
          <InfoRow label="สิ้นสุดทดลองงาน" value={formatDate(employee.probationEndDate)} />
        </InfoCard>

        <InfoCard title="ข้อมูลส่วนตัว">
          <InfoRow label="เพศ" value={employee.gender ? GENDER_LABEL[employee.gender] : null} />
          <InfoRow label="วันเกิด" value={formatDate(employee.dateOfBirth)} />
          <InfoRow
            label="สถานภาพ"
            value={employee.maritalStatus ? MARITAL_LABEL[employee.maritalStatus] : null}
          />
          <InfoRow label="เลขบัตรประชาชน" value={employee.nationalId} />
        </InfoCard>

        <InfoCard title="เงินเดือนและบัญชีธนาคาร">
          {/* Pay follows the pay type; the service blanks all three rates for people who must not see pay. */}
          <InfoRow label="ประเภทค่าจ้าง" value={COMPENSATION_LABEL[employee.compensationType] ?? null} />
          {employee.compensationType === "DAILY" ? (
            <InfoRow
              label="ค่าจ้างต่อวัน"
              value={employee.dailyRate ? formatCurrency(Number(employee.dailyRate)) : null}
            />
          ) : employee.compensationType === "HOURLY" ? (
            <InfoRow
              label="ค่าจ้างต่อชั่วโมง"
              value={employee.hourlyRate ? formatCurrency(Number(employee.hourlyRate)) : null}
            />
          ) : (
            <InfoRow
              label="เงินเดือนพื้นฐาน"
              value={employee.baseSalary ? formatCurrency(Number(employee.baseSalary)) : null}
            />
          )}
          <InfoRow label="ธนาคาร" value={employee.bankName} />
          <InfoRow label="เลขที่บัญชี" value={employee.bankAccountNo} />
        </InfoCard>

        <EmployeeDocumentList employeeId={employee.id} canEdit={canEdit} />

        {canViewAssets && (
          <InfoCard title="ทรัพย์สินที่ถือครอง">
            {heldAssets.length === 0 ? (
              <p className="text-sm text-muted-foreground">ไม่มีทรัพย์สินที่เบิกอยู่</p>
            ) : (
              heldAssets.map((a) => (
                <div key={a.id} className="flex items-start justify-between gap-4 text-sm">
                  <Link href={`/assets/${a.id}`} className="font-medium text-primary hover:underline">
                    {a.name}
                  </Link>
                  <span className="text-right text-muted-foreground">
                    {a.assetCode} · {a.category}
                    {a.assignedAt ? ` · ตั้งแต่ ${formatDate(a.assignedAt)}` : ""}
                  </span>
                </div>
              ))
            )}
          </InfoCard>
        )}
      </div>

      {canViewCompetencyGap && (
        <EmployeeCompetencyGapView employeeId={employee.id} canEdit={canEditCompetencyGap} />
      )}
    </div>
  );
}

function InfoCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

function InfoRow({
  icon: Icon,
  label,
  value,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  label: string;
  value?: string | null;
}) {
  return (
    <div className="flex items-start justify-between gap-4 text-sm">
      <span className="flex items-center gap-2 text-muted-foreground">
        {Icon && <Icon className="size-4" />}
        {label}
      </span>
      <span className="text-right font-medium text-foreground">{value || "-"}</span>
    </div>
  );
}
