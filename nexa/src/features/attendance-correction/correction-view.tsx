"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Check, X, Clock3 } from "lucide-react";
import { toast } from "sonner";

import { DesktopOnly, MobileOnly } from "@/components/mobile/mobile-screen";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { CharacterAvatar, characterFor } from "@/components/shared/character-avatar";
import { EmptyState, ErrorState, NoEmployeeState, TableLoadingState } from "@/components/shared/states";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useAuth } from "@/features/auth/auth-context";
import { formatDate, displayName } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { LeaveStatusBadge } from "@/features/leave/labels";
import { BULK_APPROVE_MAX, runBulkApprove } from "@/features/leave/bulk-approve";

import { useAttendanceCorrections, useCancelAttendanceCorrection, useDecideAttendanceCorrection } from "./hooks";
import type { AttendanceCorrectionRequest } from "./types";
import type { MissedScans } from "@/features/dashboard-daily/service";
import { MissedScansTab } from "./missed-scans-tab";

function fmtTime(iso: string | null) {
  if (!iso) return null;
  return new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }).format(
    new Date(iso),
  );
}

function line(r: AttendanceCorrectionRequest) {
  const parts = [formatDate(r.workDate)];
  if (r.requestedClockIn) parts.push(`เข้า ${fmtTime(r.requestedClockIn)}`);
  if (r.requestedClockOut) parts.push(`ออก ${fmtTime(r.requestedClockOut)}`);
  return parts.join(" · ");
}

/**
 * Three tabs: my own requests (only for an account that is an employee), requests waiting for me to decide, and the
 * scans that look forgotten (the list behind the home board's "ลืมลงเวลา" card). `tab` comes from the link (?tab=missed).
 */
export function CorrectionView({ tab, missed, lateHours }: { tab?: string; missed: MissedScans | null; lateHours: number }) {
  const { user, canAny } = useAuth();
  const canApprove = canAny(["attendance:approve", "attendance:manage"]);
  const hasEmployee = !!user.employee;
  const router = useRouter();
  const searchParams = useSearchParams();
  // Prefer the live URL so soft-nav from the home board actually switches tabs.
  const urlTab = searchParams.get("tab") ?? tab;
  const wanted = urlTab === "missed" || urlTab === "approvals" || urlTab === "me" ? urlTab : undefined;
  const available = (t: string) => (t === "me" ? hasEmployee : canApprove);
  // An account with no employee record (admin) has nothing under "my requests", so it opens on the approvals instead.
  const active = wanted && available(wanted) ? wanted : hasEmployee ? "me" : "approvals";

  return (
    <Tabs
      value={active}
      onValueChange={(v) =>
        router.replace(v === "me" ? "/attendance/corrections" : `/attendance/corrections?tab=${v}`, {
          scroll: false,
        })
      }
      className="space-y-4"
    >
      <TabsList>
        {hasEmployee && <TabsTrigger value="me">คำขอของฉัน</TabsTrigger>}
        {canApprove && <TabsTrigger value="approvals">รอคุณอนุมัติ</TabsTrigger>}
        {canApprove && <TabsTrigger value="missed">ลืมลงเวลา</TabsTrigger>}
      </TabsList>

      {hasEmployee && (
        <TabsContent value="me">
          <MyRequests />
        </TabsContent>
      )}

      {canApprove && (
        <TabsContent value="approvals">
          <Approvals />
        </TabsContent>
      )}

      {canApprove && (
        <TabsContent value="missed">
          <MissedScansTab data={missed} lateHours={lateHours} />
        </TabsContent>
      )}
    </Tabs>
  );
}

function MyRequests() {
  const hasEmployee = !!useAuth().user.employee;
  const { data, isLoading, isError, error, refetch } = useAttendanceCorrections("me");
  const cancelMut = useCancelAttendanceCorrection();
  const [cancelTarget, setCancelTarget] = useState<AttendanceCorrectionRequest | null>(null);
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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">ประวัติคำขอแก้เวลา</h2>
        {hasEmployee && (
          <Button render={<Link href="/attendance/corrections/new" />}>
            <Plus className="size-4" /> ขอแก้เวลา
          </Button>
        )}
      </div>

      {!hasEmployee ? (
        <NoEmployeeState />
      ) : isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <TableLoadingState rows={4} />
      ) : requests.length === 0 ? (
        <EmptyState icon={Clock3} title="ยังไม่มีคำขอแก้เวลา" description="ถ้าลืมลงเวลาหรือเวลาผิด กด ขอแก้เวลา ด้านบน" />
      ) : (
        <>
        <DesktopOnly>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14 text-center">ลำดับ</TableHead>
                <TableHead>วันที่ทำงาน</TableHead>
                <TableHead>เวลาเข้า</TableHead>
                <TableHead>เวลาออก</TableHead>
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
                    <Link href={`/attendance/corrections/${r.id}`} className="font-medium text-foreground hover:text-primary hover:underline">
                      {formatDate(r.workDate)}
                    </Link>
                  </TableCell>
                  <TableCell className="tabular-nums">{fmtTime(r.requestedClockIn) ?? "-"}</TableCell>
                  <TableCell className="tabular-nums">{fmtTime(r.requestedClockOut) ?? "-"}</TableCell>
                  <TableCell className="whitespace-normal break-words text-muted-foreground">{r.reason || "-"}</TableCell>
                  <TableCell className="text-center">
                    <LeaveStatusBadge status={r.status} />
                  </TableCell>
                  <TableCell className="text-center">
                    {r.status === "PENDING" ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-9 text-destructive"
                        aria-label={`ยกเลิกคำขอแก้เวลา ${formatDate(r.workDate)}`}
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
              <Link href={`/attendance/corrections/${r.id}`} className="min-w-0 flex-1">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground">คำขอแก้เวลา</span>
                    <LeaveStatusBadge status={r.status} />
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground">{line(r)}</p>
                </div>
              </Link>
              {r.status === "PENDING" && (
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
        title="ยกเลิกคำขอแก้เวลา"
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
  const { data, isLoading, isError, refetch } = useAttendanceCorrections("team", "PENDING");
  const decideMut = useDecideAttendanceCorrection();
  const requests = data?.data ?? [];
  // "อนุมัติที่เลือก" (same flow as leave): desktop only. Only ids still in the list count, so a request someone else
  // decided meanwhile drops out of the selection.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);
  // The rows the confirmation was opened with: the list refreshes after every approval, so the dialog must not follow it.
  const [batch, setBatch] = useState<AttendanceCorrectionRequest[]>([]);
  const selected = requests.filter((r) => picked.has(r.id));
  const allPicked = requests.length > 0 && selected.length === requests.length;
  const togglePick = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  async function approveSelected() {
    setBulkRunning(true);
    try {
      const res = await runBulkApprove(
        batch.map((r) => r.id),
        (id) => decideMut.mutateAsync({ id, action: "approve" }),
      );
      setPicked(new Set(res.skipped.concat(res.failed ? [res.failed.id] : [])));
      if (!res.failed) {
        toast.success(`อนุมัติแล้ว ${res.done.length} รายการ`);
      } else {
        const who = batch.find((r) => r.id === res.failed!.id);
        toast.error(
          `อนุมัติแล้ว ${res.done.length} จาก ${batch.length} รายการ หยุดที่ ${who ? displayName(who.employee) : "รายการถัดไป"}: ${res.failed.message}${res.skipped.length ? ` (ยังไม่ได้ทำ ${res.skipped.length} รายการ)` : ""}`,
        );
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("อนุมัติ"));
    } finally {
      setBulkRunning(false);
      setBulkOpen(false);
    }
  }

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
    return <EmptyState icon={Check} title="ไม่มีคำขอรอคุณอนุมัติ" description="คำขอแก้เวลาของทีมที่รอคุณอนุมัติจะแสดงที่นี่" />;
  }

  return (
    <>
    <DesktopOnly>
      {selected.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-3 rounded-md border border-primary/40 bg-accent px-3 py-2" role="status">
          <span className="text-sm font-medium tabular-nums">เลือกแล้ว {selected.length} รายการ</span>
          <Button size="sm" disabled={bulkRunning || selected.length > BULK_APPROVE_MAX} onClick={() => {
            setBatch(selected);
            setBulkOpen(true);
          }}>
            <Check className="size-4" /> อนุมัติที่เลือก
          </Button>
          <Button variant="ghost" size="sm" disabled={bulkRunning} onClick={() => setPicked(new Set())}>
            ล้างที่เลือก
          </Button>
          {selected.length > BULK_APPROVE_MAX && <span className="text-sm text-destructive">อนุมัติครั้งละไม่เกิน {BULK_APPROVE_MAX} รายการ</span>}
        </div>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <Checkbox checked={allPicked} onCheckedChange={(on) => setPicked(on ? new Set(requests.map((r) => r.id)) : new Set())} aria-label="เลือกทุกรายการ" />
            </TableHead>
            <TableHead className="w-14 text-center">ลำดับ</TableHead>
            <TableHead>ผู้ขอ</TableHead>
            <TableHead>วันที่ทำงาน</TableHead>
            <TableHead>เวลาเข้า</TableHead>
            <TableHead>เวลาออก</TableHead>
            <TableHead className="w-full">เหตุผล</TableHead>
            <TableHead className="text-center">จัดการ</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {requests.map((r, i) => (
            <TableRow key={r.id}>
              <TableCell>
                <Checkbox checked={picked.has(r.id)} onCheckedChange={(on) => togglePick(r.id, !!on)} aria-label={`เลือก ${displayName(r.employee)}`} />
              </TableCell>
              <TableCell className="text-center tabular-nums">{i + 1}</TableCell>
              <TableCell>
                <Link href={`/attendance/corrections/${r.id}`} className="flex items-center gap-2 font-medium text-foreground hover:text-primary hover:underline">
                  <Avatar className="size-8">
                    {r.employee.avatarUrl && <AvatarImage src={r.employee.avatarUrl} alt={r.employee.firstName} />}
                    <AvatarFallback className="bg-transparent p-0">
                      <CharacterAvatar character={characterFor({ gender: r.employee.gender ?? null })} seed={r.employee.id} className="size-full" />
                    </AvatarFallback>
                  </Avatar>
                  {displayName(r.employee)}
                </Link>
              </TableCell>
              <TableCell className="tabular-nums">{formatDate(r.workDate)}</TableCell>
              <TableCell className="tabular-nums">{fmtTime(r.requestedClockIn) ?? "-"}</TableCell>
              <TableCell className="tabular-nums">{fmtTime(r.requestedClockOut) ?? "-"}</TableCell>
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
      <ConfirmDialog
        open={bulkOpen}
        onOpenChange={(o) => !bulkRunning && setBulkOpen(o)}
        title={`อนุมัติ ${batch.length} คำขอแก้เวลา?`}
        description="ระบบอนุมัติทีละรายการตามลำดับ ถ้ามีรายการใดไม่ผ่าน จะหยุดตรงนั้นและบอกว่าหยุดที่ใคร"
        confirmLabel={`อนุมัติ ${batch.length} รายการ`}
        cancelLabel="ปิด"
        loading={bulkRunning}
        onConfirm={approveSelected}
      >
        <ul className="max-h-60 space-y-1 overflow-y-auto rounded-md border border-border p-2 text-sm">
          {batch.map((r) => (
            <li key={r.id} className="flex flex-wrap justify-between gap-x-3">
              <span className="font-medium">{displayName(r.employee)}</span>
              <span className="tabular-nums text-muted-foreground">{line(r)}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </DesktopOnly>
    <MobileOnly className="space-y-2">
      {requests.map((r) => (
        <Card key={r.id} className="flex-row items-center justify-between gap-3 p-4">
          <Link href={`/attendance/corrections/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3">
            <Avatar className="size-9">
              {r.employee.avatarUrl && <AvatarImage src={r.employee.avatarUrl} alt={r.employee.firstName} />}
              <AvatarFallback className="bg-transparent p-0">
                <CharacterAvatar character={characterFor({ gender: r.employee.gender ?? null })} seed={r.employee.id} className="size-full" />
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">
                {displayName(r.employee)}
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {line(r)}
                {r.reason ? ` · ${r.reason}` : ""}
              </p>
            </div>
          </Link>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={decideMut.isPending} onClick={() => decide(r.id, "reject")}>
              <X className="size-4" /> ไม่อนุมัติ
            </Button>
            <Button size="sm" disabled={decideMut.isPending} onClick={() => decide(r.id, "approve")}>
              <Check className="size-4" /> อนุมัติ
            </Button>
          </div>
        </Card>
      ))}
    </MobileOnly>
    </>
  );
}
