"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PageActions } from "@/components/layout/page-chrome";
import { Plus, Check, X, Timer, UserRoundX } from "lucide-react";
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
import { formatDate, displayName } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { LeaveStatusBadge } from "@/features/leave/labels";

import { useOvertime, useCancelOvertime, useDecideOvertime } from "./hooks";
import type { OvertimeRequest } from "./types";
import { otTimeRangeLabel } from "./calc";
import { DesktopOnly, MobileOnly } from "@/components/mobile/mobile-screen";

function line(r: OvertimeRequest) {
  return `${formatDate(r.date)} · ${otTimeRangeLabel(r.startTime, r.endTime)} · ${r.hours} ชม.${r.multiplier >= 2 ? " · วันหยุด 2 เท่า" : ""}`;
}

export function OvertimeView({ defaultTab = "me" }: { defaultTab?: "me" | "approvals" }) {
  const { canAny, user } = useAuth();
  // An account with no employee record (e.g. a pure admin) has no requests of
  // its own; open on the team queue instead of an empty/error "mine" tab.
  const hasEmployee = !!user.employee;
  const canApprove = canAny(["overtime:approve", "overtime:manage"]);
  const router = useRouter();
  const searchParams = useSearchParams();
  // ?view=overview is the older follow-up deep-link; treat it like approvals.
  const viewParam = searchParams.get("view");
  const urlTab =
    viewParam === "approvals" || viewParam === "overview"
      ? "approvals"
      : viewParam === "me"
        ? "me"
        : defaultTab;
  const tab = canApprove ? (hasEmployee ? urlTab : "approvals") : "me";

  return (
    <Tabs
      value={tab}
      onValueChange={(v) => router.replace(v === "me" ? "/overtime" : "/overtime?view=approvals", { scroll: false })}
      className="space-y-4"
    >
      <TabsList>
        <TabsTrigger value="me">คำขอของฉัน</TabsTrigger>
        {canApprove && <TabsTrigger value="approvals">รอคุณอนุมัติ</TabsTrigger>}
      </TabsList>

      <TabsContent value="me">
        <MyRequests />
      </TabsContent>

      {canApprove && (
        <TabsContent value="approvals">
          <Approvals />
        </TabsContent>
      )}
    </Tabs>
  );
}

function MyRequests() {
  const { user } = useAuth();
  const hasEmployee = !!user.employee;
  const { data, isLoading, isError, refetch } = useOvertime("me", undefined, { enabled: hasEmployee });
  const cancelMut = useCancelOvertime();
  const [cancelTarget, setCancelTarget] = useState<OvertimeRequest | null>(null);
  const requests = data?.data ?? [];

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
        description="จึงไม่มีประวัติคำขอ OT ของตัวเอง ดูและอนุมัติคำขอของทีมได้ที่แท็บ รอคุณอนุมัติ"
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">ประวัติคำขอ OT</h2>
        <PageActions>
          <Button render={<Link href="/overtime/new" />}>
            <Plus className="size-4" /> ขอ OT
          </Button>
        </PageActions>
      </div>

      {isError ? (
        <ErrorState onRetry={() => refetch()} />
      ) : isLoading ? (
        <TableLoadingState rows={4} />
      ) : requests.length === 0 ? (
        <EmptyState icon={Timer} title="ยังไม่มีคำขอ OT" description="กด ขอ OT ด้านบนเพื่อเริ่ม" />
      ) : (
        <>
        <DesktopOnly>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14 text-center">ลำดับ</TableHead>
                <TableHead>วันที่</TableHead>
                <TableHead>เวลา</TableHead>
                <TableHead>ชั่วโมง</TableHead>
                <TableHead>อัตรา</TableHead>
                <TableHead className="w-full">เหตุผล</TableHead>
                <TableHead className="text-center">สถานะ</TableHead>
                <TableHead className="text-center">จัดการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.map((r, i) => (
                <TableRow key={r.id}>
                  <TableCell className="text-center tabular-nums">{i + 1}</TableCell>
                  <TableCell className="tabular-nums">
                    <Link href={`/overtime/${r.id}`} className="font-medium text-foreground hover:text-primary hover:underline">
                      {formatDate(r.date)}
                    </Link>
                  </TableCell>
                  <TableCell className="tabular-nums">{otTimeRangeLabel(r.startTime, r.endTime)}</TableCell>
                  <TableCell className="tabular-nums">{r.hours} ชม.</TableCell>
                  <TableCell>{r.multiplier >= 2 ? "วันหยุด 2 เท่า" : "ปกติ"}</TableCell>
                  <TableCell className="whitespace-normal break-words text-muted-foreground">{r.reason || "-"}</TableCell>
                  <TableCell className="text-center">
                    <LeaveStatusBadge status={r.status} />
                  </TableCell>
                  <TableCell className="text-center">
                    {r.status === "PENDING" || r.status === "APPROVED" ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-9 text-destructive"
                        aria-label={`ยกเลิกคำขอ OT ${formatDate(r.date)}`}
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
              <Link href={`/overtime/${r.id}`} className="min-w-0 flex-1">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground">OT</span>
                    <LeaveStatusBadge status={r.status} />
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground">{line(r)}</p>
                </div>
              </Link>
              {(r.status === "PENDING" || r.status === "APPROVED") && (
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setCancelTarget(r)}>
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
        title="ยกเลิกคำขอ OT"
        description={cancelTarget ? `ต้องการยกเลิกคำขอ ${line(cancelTarget)} ใช่หรือไม่?` : undefined}
        destructive
        confirmLabel="ยกเลิกคำขอ"
        cancelLabel="ปิด"
        loading={cancelMut.isPending}
        onConfirm={confirmCancel}
      />
    </div>
  );
}

function Approvals() {
  const { data, isLoading, isError, refetch } = useOvertime("team", "PENDING");
  const decideMut = useDecideOvertime();
  const requests = data?.data ?? [];

  async function decide(id: string, action: "approve" | "reject", multiplier?: number) {
    try {
      const dayType =
        action === "approve" ? (multiplier !== undefined && multiplier >= 2 ? "DAY_OFF" : "NORMAL") : undefined;
      await decideMut.mutateAsync({ id, action, dayType });
      toast.success(action === "approve" ? "อนุมัติแล้ว" : "ไม่อนุมัติคำขอแล้ว");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("บันทึกผล"));
    }
  }

  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading) return <TableLoadingState rows={4} />;
  if (requests.length === 0) {
    return <EmptyState icon={Check} title="ไม่มีคำขอรอคุณอนุมัติ" description="คำขอ OT ของทีมที่รอการอนุมัติจะแสดงที่นี่" />;
  }

  return (
    <>
    <DesktopOnly>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-14 text-center">ลำดับ</TableHead>
            <TableHead>ผู้ขอ</TableHead>
            <TableHead>วันที่</TableHead>
            <TableHead>เวลา</TableHead>
            <TableHead>ชั่วโมง</TableHead>
            <TableHead>อัตรา</TableHead>
            <TableHead className="w-full">เหตุผล</TableHead>
            <TableHead className="text-center">จัดการ</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {requests.map((r, i) => (
            <TableRow key={r.id}>
              <TableCell className="text-center tabular-nums">{i + 1}</TableCell>
              <TableCell>
                <Link href={`/overtime/${r.id}`} className="flex items-center gap-2 font-medium text-foreground hover:text-primary hover:underline">
                  <Avatar className="size-8">
                    {r.employee.avatarUrl && <AvatarImage src={r.employee.avatarUrl} alt={r.employee.firstName} />}
                    <AvatarFallback className="bg-transparent p-0">
                      <CharacterAvatar character={characterFor({ gender: r.employee.gender ?? null })} seed={r.employee.id} className="size-full" />
                    </AvatarFallback>
                  </Avatar>
                  {displayName(r.employee)}
                </Link>
              </TableCell>
              <TableCell className="tabular-nums">{formatDate(r.date)}</TableCell>
              <TableCell className="tabular-nums">{otTimeRangeLabel(r.startTime, r.endTime)}</TableCell>
              <TableCell className="tabular-nums">{r.hours} ชม.</TableCell>
              <TableCell>{r.multiplier >= 2 ? "วันหยุด 2 เท่า" : "ปกติ"}</TableCell>
              <TableCell className="whitespace-normal break-words text-muted-foreground">{r.reason || "-"}</TableCell>
              <TableCell>
                <div className="flex items-center justify-center gap-2">
                  <Button variant="outline" size="sm" disabled={decideMut.isPending} onClick={() => decide(r.id, "reject")}>
                    <X className="size-4" /> ไม่อนุมัติ
                  </Button>
                  <Button size="sm" disabled={decideMut.isPending} onClick={() => decide(r.id, "approve", r.multiplier)}>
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
          <Link href={`/overtime/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3">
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
                {line(r)}
                {r.reason ? ` · ${r.reason}` : ""}
              </p>
            </div>
          </Link>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11" disabled={decideMut.isPending} onClick={() => decide(r.id, "reject")}>
              <X className="size-4" /> ไม่อนุมัติ
            </Button>
            <Button className="h-11" disabled={decideMut.isPending} onClick={() => decide(r.id, "approve", r.multiplier)}>
              <Check className="size-4" /> อนุมัติ
            </Button>
          </div>
        </Card>
      ))}
    </MobileOnly>
    </>
  );
}
