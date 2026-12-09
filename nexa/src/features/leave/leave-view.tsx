"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PageActions } from "@/components/layout/page-chrome";
import { Plus, Check, X, CalendarDays, UserRoundX } from "lucide-react";
import { toast } from "sonner";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { CharacterAvatar, characterFor } from "@/components/shared/character-avatar";
import { EmptyState, ErrorState, TableLoadingState } from "@/components/shared/states";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useAuth } from "@/features/auth/auth-context";
import { displayName } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { bangkokParts } from "@/lib/datetime";

import { BalanceCards } from "./balance-cards";
import { useLeave, useCancelLeave, useDecideLeave } from "./hooks";
import { leaveCancelProblem } from "./cancel-rule";
import { LEAVE_TYPE_LABEL, LeaveStatusBadge, HALF_DAY_PERIOD_LABEL } from "./labels";
import type { LeaveRequest } from "./types";
import { DesktopOnly, MobileOnly } from "@/components/mobile/mobile-screen";

function fmtDate(iso: string) {
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(iso),
  );
}

function dateRange(r: LeaveRequest) {
  if (r.unit === "HOUR" && r.startTime && r.endTime) {
    return `${fmtDate(r.startDate)} (${r.startTime}–${r.endTime})`;
  }
  return r.startDate === r.endDate ? fmtDate(r.startDate) : `${fmtDate(r.startDate)} – ${fmtDate(r.endDate)}`;
}

function amountLabel(r: LeaveRequest) {
  if (r.unit === "HOUR") return `${r.hours} ชม.`;
  // A half-day request's "0.5 วัน" alone doesn't say which half — the
  // approver needs morning vs. afternoon, not just the count (older
  // requests from before halfDayPeriod existed fall back to a plain "ครึ่งวัน").
  if (r.halfDay) return `ครึ่งวัน${r.halfDayPeriod ? ` (${HALF_DAY_PERIOD_LABEL[r.halfDayPeriod]})` : ""}`;
  return `${r.days} วัน`;
}

export function LeaveView({ defaultTab = "me" }: { defaultTab?: "me" | "approvals" | "team" }) {
  const { canAny, user } = useAuth();
  // An account with no employee record (e.g. a pure admin) has no requests of
  // its own; open on the team queue instead of an empty/error "mine" tab.
  const hasEmployee = !!user.employee;
  const canApprove = canAny(["leave:approve", "leave:manage"]);
  const router = useRouter();
  const searchParams = useSearchParams();
  const viewParam = searchParams.get("view");
  const urlTab =
    viewParam === "overview"
      ? "team"
      : viewParam === "approvals" || viewParam === "team" || viewParam === "me"
        ? viewParam
        : defaultTab;
  const tab = canApprove
    ? hasEmployee || urlTab === "team"
      ? urlTab
      : "approvals"
    : "me";

  return (
    <Tabs
      value={tab}
      onValueChange={(v) =>
        router.replace(
          v === "me" ? "/leave" : v === "team" ? "/leave?view=overview" : `/leave?view=${v}`,
          { scroll: false },
        )
      }
      className="space-y-4"
    >
      <TabsList>
        <TabsTrigger value="me">คำขอของฉัน</TabsTrigger>
        {canApprove && <TabsTrigger value="approvals">รอคุณอนุมัติ</TabsTrigger>}
        {canApprove && <TabsTrigger value="team">ลาของทีม</TabsTrigger>}
      </TabsList>

      <TabsContent value="me" className="space-y-5">
        <MyRequests />
      </TabsContent>

      {canApprove && (
        <TabsContent value="approvals" className="space-y-4">
          <Approvals />
        </TabsContent>
      )}

      {canApprove && (
        <TabsContent value="team" className="space-y-5">
          <TeamLeave />
        </TabsContent>
      )}
    </Tabs>
  );
}

function MyRequests() {
  const { user, can } = useAuth();
  const hasEmployee = !!user.employee;
  const { data, isLoading, isError, refetch } = useLeave("me", undefined, { enabled: hasEmployee });
  const cancelMut = useCancelLeave();
  const [cancelTarget, setCancelTarget] = useState<LeaveRequest | null>(null);
  const requests = data?.data ?? [];
  // The same rule the server applies: approved leave that has started is cancelled by HR, not by the employee.
  const isHr = can("leave:approve");
  const todayBangkok = bangkokParts().dateUTC;
  const canCancel = (r: LeaveRequest) =>
    leaveCancelProblem({ status: r.status, startDate: r.startDate, todayBangkok, isOwn: true, isHr }) === null;

  async function confirmCancel() {
    if (!cancelTarget) return;
    try {
      await cancelMut.mutateAsync(cancelTarget.id);
      toast.success("ยกเลิกคำขอแล้ว");
      setCancelTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ยกเลิกคำขอ"));
    }
  }

  if (!hasEmployee) {
    return (
      <EmptyState
        icon={UserRoundX}
        title="บัญชีนี้ไม่ได้ผูกกับข้อมูลพนักงาน"
        description="จึงไม่มีประวัติการลาของตัวเอง ดูและอนุมัติคำขอของทีมได้ที่แท็บ รอคุณอนุมัติ"
      />
    );
  }

  return (
    <>
      <BalanceCards />

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">ประวัติการลา</h2>
        {/* The phone's ประวัติการลา is its own screen with no row for page buttons, so ขอลา sits here on a phone. */}
        <MobileOnly>
          <Button render={<Link href="/leave/new" />}>
            <Plus className="size-4" /> ขอลา
          </Button>
        </MobileOnly>
        <PageActions desktopOnly>
          <Button render={<Link href="/leave/new" />}>
            <Plus className="size-4" /> ขอลา
          </Button>
        </PageActions>
      </div>

      {isError ? (
        <ErrorState onRetry={() => refetch()} />
      ) : isLoading ? (
        <TableLoadingState rows={4} />
      ) : requests.length === 0 ? (
        <EmptyState icon={CalendarDays} title="ยังไม่มีคำขอลา" description="กด ขอลา ด้านบนเพื่อเริ่ม" />
      ) : (
        <>
        <DesktopOnly>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14 text-center">ลำดับ</TableHead>
                <TableHead>ประเภทการลา</TableHead>
                <TableHead>วันที่ลา</TableHead>
                <TableHead>จำนวน</TableHead>
                <TableHead className="w-full">เหตุผล</TableHead>
                <TableHead className="text-center">สถานะ</TableHead>
                <TableHead className="text-center">จัดการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.map((r, i) => (
                <TableRow key={r.id}>
                  <TableCell className="text-center tabular-nums">{i + 1}</TableCell>
                  <TableCell>
                    <Link href={`/leave/${r.id}`} className="font-medium text-foreground hover:text-primary hover:underline">
                      {LEAVE_TYPE_LABEL[r.type]}
                    </Link>
                  </TableCell>
                  <TableCell className="tabular-nums">{dateRange(r)}</TableCell>
                  <TableCell className="tabular-nums">{amountLabel(r)}</TableCell>
                  <TableCell className="whitespace-normal break-words text-muted-foreground">{r.reason || "-"}</TableCell>
                  <TableCell className="text-center">
                    <LeaveStatusBadge status={r.status} />
                  </TableCell>
                  <TableCell className="text-center">
                    {canCancel(r) ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-9 text-destructive"
                        aria-label={`ยกเลิกคำขอ${LEAVE_TYPE_LABEL[r.type]} ${dateRange(r)}`}
                        title="ยกเลิกคำขอ"
                        onClick={() => setCancelTarget(r)}
                      >
                        <X className="size-4" />
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DesktopOnly>
        <MobileOnly className="space-y-2">
          {requests.map((r) => (
            <Card key={r.id} className="flex-row items-center justify-between gap-3 p-4">
              <Link href={`/leave/${r.id}`} className="min-w-0 flex-1">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground">{LEAVE_TYPE_LABEL[r.type]}</span>
                    <LeaveStatusBadge status={r.status} />
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {dateRange(r)} · {amountLabel(r)}{r.reason ? ` · ${r.reason}` : ""}
                  </p>
                </div>
              </Link>
              {canCancel(r) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  onClick={() => setCancelTarget(r)}
                >
                  ยกเลิก
                </Button>
              )}
            </Card>
          ))}
        </MobileOnly>
        </>
      )}

      <ConfirmDialog
        open={!!cancelTarget}
        onOpenChange={(o) => !o && setCancelTarget(null)}
        title="ยกเลิกคำขอลา"
        description={cancelTarget ? `ต้องการยกเลิกคำขอ${LEAVE_TYPE_LABEL[cancelTarget.type]} (${dateRange(cancelTarget)}) ใช่หรือไม่?` : undefined}
        destructive
        confirmLabel="ยกเลิกคำขอ"
        cancelLabel="ปิด"
        loading={cancelMut.isPending}
        onConfirm={confirmCancel}
      />
    </>
  );
}

function Approvals() {
  const { data, isLoading, isError, refetch } = useLeave("team", "PENDING");
  const decideMut = useDecideLeave();
  const requests = data?.data ?? [];

  async function decide(id: string, action: "approve" | "reject") {
    try {
      await decideMut.mutateAsync({ id, action });
      toast.success(action === "approve" ? "อนุมัติแล้ว" : "ไม่อนุมัติคำขอแล้ว");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("บันทึกผล"));
    }
  }

  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading) return <TableLoadingState rows={4} />;
  if (requests.length === 0) {
    return <EmptyState icon={Check} title="ไม่มีคำขอรอคุณอนุมัติ" description="คำขอลาของทีมที่รอการอนุมัติจะแสดงที่นี่" />;
  }

  return (
    <>
    <DesktopOnly>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-14 text-center">ลำดับ</TableHead>
            <TableHead>ผู้ขอลา</TableHead>
            <TableHead>ประเภทการลา</TableHead>
            <TableHead>วันที่ลา</TableHead>
            <TableHead>จำนวน</TableHead>
            <TableHead className="w-full">เหตุผล</TableHead>
            <TableHead className="text-center">จัดการ</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {requests.map((r, i) => (
            <TableRow key={r.id}>
              <TableCell className="text-center tabular-nums">{i + 1}</TableCell>
              <TableCell>
                <Link href={`/leave/${r.id}`} className="flex items-center gap-2 font-medium text-foreground hover:text-primary hover:underline">
                  <Avatar className="size-8">
                    {r.employee.avatarUrl && <AvatarImage src={r.employee.avatarUrl} alt={r.employee.firstName} />}
                    <AvatarFallback className="bg-transparent p-0">
                      <CharacterAvatar character={characterFor({ gender: r.employee.gender ?? null })} seed={r.employee.id} className="size-full" />
                    </AvatarFallback>
                  </Avatar>
                  {displayName(r.employee)}
                </Link>
              </TableCell>
              <TableCell>{LEAVE_TYPE_LABEL[r.type]}</TableCell>
              <TableCell className="tabular-nums">{dateRange(r)}</TableCell>
              <TableCell className="tabular-nums">{amountLabel(r)}</TableCell>
              <TableCell className="whitespace-normal break-words text-muted-foreground">{r.reason || "-"}</TableCell>
              <TableCell>
                <div className="flex items-center justify-center gap-2">
                  <Button variant="outline" size="sm" disabled={decideMut.isPending} onClick={() => decide(r.id, "reject")}>
                    <X className="size-4" /> ไม่อนุมัติ
                  </Button>
                  <Button size="sm" disabled={decideMut.isPending} onClick={() => decide(r.id, "approve")}>
                    <Check className="size-4" /> อนุมัติ
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </DesktopOnly>
    <MobileOnly className="space-y-2">
      {requests.map((r) => (
        <Card key={r.id} className="gap-3 p-4">
          <Link href={`/leave/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar className="size-9">
              {r.employee.avatarUrl && <AvatarImage src={r.employee.avatarUrl} alt={r.employee.firstName} />}
              <AvatarFallback className="bg-transparent p-0">
                <CharacterAvatar character={characterFor({ gender: r.employee.gender ?? null })} seed={r.employee.id} className="size-full" />
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="font-medium break-words text-foreground">
                {displayName(r.employee)}
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {LEAVE_TYPE_LABEL[r.type]} · {dateRange(r)} · {amountLabel(r)}
                {r.reason ? ` · ${r.reason}` : ""}
              </p>
            </div>
          </Link>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11" disabled={decideMut.isPending}
              onClick={() => decide(r.id, "reject")}
            >
              <X className="size-4" /> ไม่อนุมัติ
            </Button>
            <Button className="h-11" disabled={decideMut.isPending} onClick={() => decide(r.id, "approve")}>
              <Check className="size-4" /> อนุมัติ
            </Button>
          </div>
        </Card>
      ))}
    </MobileOnly>
    </>
  );
}

const TEAM_PAST_DAYS = 30;

/**
 * Every approved or waiting leave of the people the caller approves for
 * (company-wide for HR): today and later first, then the last
 * {@link TEAM_PAST_DAYS} days. The home page's "ดูคำขอลาทั้งหมด" opens this
 * tab; it used to open รออนุมัติ, which is empty once everything is approved.
 */
function TeamLeave() {
  const { data, isLoading, isError, refetch } = useLeave("team");
  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading) return <TableLoadingState rows={4} />;

  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
  const since = new Date(Date.parse(today) - TEAM_PAST_DAYS * 86_400_000).toISOString().slice(0, 10);
  const live = (data?.data ?? []).filter((r) => r.status === "APPROVED" || r.status === "PENDING");
  const upcoming = live
    .filter((r) => r.endDate.slice(0, 10) >= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = live
    .filter((r) => r.endDate.slice(0, 10) < today && r.endDate.slice(0, 10) >= since)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));

  if (upcoming.length === 0 && past.length === 0) {
    return <EmptyState icon={CalendarDays} title="ยังไม่มีการลาของทีม" description={`การลาที่อนุมัติหรือรออนุมัติ ตั้งแต่ ${TEAM_PAST_DAYS} วันก่อนจนถึงล่วงหน้า จะแสดงที่นี่`} />;
  }
  return (
    <>
      <TeamLeaveList title={`วันนี้และล่วงหน้า (${upcoming.length})`} rows={upcoming} empty="ไม่มีใครลาวันนี้หรือล่วงหน้า" />
      <TeamLeaveList title={`${TEAM_PAST_DAYS} วันที่ผ่านมา (${past.length})`} rows={past} empty={`ไม่มีการลาใน ${TEAM_PAST_DAYS} วันที่ผ่านมา`} />
    </>
  );
}

function TeamLeaveList({ title, rows, empty }: { title: string; rows: LeaveRequest[]; empty: string }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <>
        <DesktopOnly>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14 text-center">ลำดับ</TableHead>
                <TableHead>ผู้ขอลา</TableHead>
                <TableHead>ประเภทการลา</TableHead>
                <TableHead>วันที่ลา</TableHead>
                <TableHead>จำนวน</TableHead>
                <TableHead className="text-center">สถานะ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={r.id}>
                  <TableCell className="text-center tabular-nums">{i + 1}</TableCell>
                  <TableCell className="w-full">
                    <Link href={`/leave/${r.id}`} className="flex items-center gap-2 font-medium text-foreground hover:text-primary hover:underline">
                      <Avatar className="size-8">
                        {r.employee.avatarUrl && <AvatarImage src={r.employee.avatarUrl} alt={r.employee.firstName} />}
                        <AvatarFallback className="bg-transparent p-0">
                          <CharacterAvatar character={characterFor({ gender: r.employee.gender ?? null })} seed={r.employee.id} className="size-full" />
                        </AvatarFallback>
                      </Avatar>
                      {displayName(r.employee)}
                    </Link>
                  </TableCell>
                  <TableCell>{LEAVE_TYPE_LABEL[r.type]}</TableCell>
                  <TableCell className="tabular-nums">{dateRange(r)}</TableCell>
                  <TableCell className="tabular-nums">{amountLabel(r)}</TableCell>
                  <TableCell className="text-center">
                    <LeaveStatusBadge status={r.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DesktopOnly>
        <MobileOnly className="space-y-2">
        {rows.map((r) => (
          <Card key={r.id} className="p-0">
            <Link href={`/leave/${r.id}`} className="flex min-h-11 items-center gap-3 p-4">
              <Avatar className="size-9">
                {r.employee.avatarUrl && <AvatarImage src={r.employee.avatarUrl} alt={r.employee.firstName} />}
                <AvatarFallback className="bg-transparent p-0">
                  <CharacterAvatar character={characterFor({ gender: r.employee.gender ?? null })} seed={r.employee.id} className="size-full" />
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-words text-foreground">{displayName(r.employee)}</span>
                  <LeaveStatusBadge status={r.status} />
                </div>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {LEAVE_TYPE_LABEL[r.type]} · {dateRange(r)} · {amountLabel(r)}
                </p>
              </div>
            </Link>
          </Card>
        ))}
        </MobileOnly>
        </>
      )}
    </section>
  );
}
