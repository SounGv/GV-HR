"use client";

import { roleLabel as roleName } from "@/lib/role-label";
import { useState } from "react";
import Link from "next/link";
import { Search, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, TableLoadingState } from "@/components/shared/states";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { StatusChip } from "@/components/shared/status-chip";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { loginIdentifier, displayName } from "@/lib/format";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDeleteUser, useResetUserTwoFactor, useUsers } from "./hooks";
import type { AdminUser, AiAccessScope } from "./types";

const AI_SCOPE_LABEL: Record<AiAccessScope, string> = {
  TEAM: "AI: ทีม",
  DEPARTMENT: "AI: แผนก",
  COMPANY: "AI: องค์กร",
};

/** The name a row, a toast or a dialog shows for an account: the employee's name, else the login id. */
const nameOf = (u: AdminUser) => (u.employee ? displayName(u.employee) : loginIdentifier(u));

export function UsersRoles({ canResetTwoFactor, viewerUserId }: { canResetTwoFactor: boolean; viewerUserId: string }) {
  /** Super Admin may turn someone else's 2FA off (lost phone); their own goes through the profile page. Same rule on cards and rows. */
  const showReset = (u: AdminUser) => canResetTwoFactor && u.twoFactorEnabled && u.id !== viewerUserId;
  const showDelete = (u: AdminUser) => u.id !== viewerUserId;
  const isMobile = useIsMobile();
  const { data, isLoading, isError, refetch } = useUsers();
  const allUsers = data?.data ?? [];
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const users = q
    ? allUsers.filter((u) => {
        return (
          nameOf(u).toLowerCase().includes(q) ||
          (u.email ?? "").toLowerCase().includes(q) ||
          (u.username ?? "").toLowerCase().includes(q) ||
          (u.employee?.employeeCode ?? "").toLowerCase().includes(q)
        );
      })
    : allUsers;
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const deleteMut = useDeleteUser();
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const resetMut = useResetUserTwoFactor();

  async function confirmReset() {
    if (!resetTarget) return;
    try {
      await resetMut.mutateAsync(resetTarget.id);
      toast.success(`ปิด 2FA ของ ${nameOf(resetTarget)} แล้ว`);
      setResetTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ปิด 2FA"));
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    try {
      await deleteMut.mutateAsync(deleteTarget.id);
      toast.success("ลบบัญชีผู้ใช้แล้ว");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ลบบัญชีผู้ใช้"));
    }
  }

  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading) return <TableLoadingState rows={5} />;

  return (
    <div className="space-y-3">
      <div className="relative max-w-xs max-sm:max-w-none">
        <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="ค้นหาชื่อ รหัสพนักงาน หรืออีเมล"
          className="pl-8 max-sm:h-11"
        />
      </div>

      {users.length === 0 ? (
        <EmptyState icon={Search} title="ไม่พบผู้ใช้ที่ตรงกับคำค้นหา" description="ลองค้นหาด้วยคำอื่น" />
      ) : isMobile === true ? (
        <ul className="space-y-3">
          {users.map((u) => (
            <li key={u.id} className="rounded-lg bg-card p-4  ring-1 ring-border/60">
              <p className="text-base font-semibold break-words text-foreground">
                {nameOf(u)}
              </p>
              <p className="text-sm break-all text-muted-foreground">{u.email ?? `@${u.username}`}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {u.roleNames.length > 0 ? (
                  u.roleNames.map((n) => (
                    <span key={n} className="rounded-sm bg-primary/10 px-2.5 py-1 text-xs text-primary">
                      {roleName(n)}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground">ไม่มีบทบาท</span>
                )}
                {u.aiAccessScope && (
                  <span className="rounded-sm bg-info/10 px-2.5 py-1 text-xs text-info">
                    {AI_SCOPE_LABEL[u.aiAccessScope]}
                  </span>
                )}
                {u.twoFactorEnabled && <StatusChip tone="success" label="2FA เปิดอยู่" />}
              </div>
              <div className="mt-3 grid grid-cols-[1fr_1fr_auto] gap-2 border-t border-border pt-3">
                <Button variant="outline" className="h-11" render={<Link href={`/admin/users/${u.id}/roles`} />}>
                  แก้ไขบทบาท
                </Button>
                <Button variant="outline" className="h-11" render={<Link href={`/admin/users/${u.id}/ai-access`} />}>
                  น้องวีบอท
                </Button>
                {showDelete(u) && (
                  <Button
                    variant="outline"
                    className="size-11 text-destructive hover:text-destructive"
                    size="icon"
                    aria-label="ลบบัญชีผู้ใช้"
                    onClick={() => setDeleteTarget(u)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
                {showReset(u) && (
                  <Button variant="outline" className="col-span-3 h-11" onClick={() => setResetTarget(u)}>
                    ปิด 2FA
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14 text-center">ลำดับ</TableHead>
                <TableHead className="w-full">ผู้ใช้</TableHead>
                <TableHead>บทบาท</TableHead>
                <TableHead className="text-center">จัดการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
          {users.map((u, i) => (
            <TableRow key={u.id}>
              <TableCell className="text-center tabular-nums">{i + 1}</TableCell>
              <TableCell>
                <div className="font-medium">
                  {nameOf(u)}
                </div>
                <div className="text-xs text-muted-foreground">{u.email ?? `@${u.username}`}</div>
              </TableCell>
              <TableCell className="whitespace-normal">
                <div className="flex flex-wrap gap-1">
                  {u.roleNames.length > 0 ? (
                    u.roleNames.map((n) => (
                      <span key={n} className="rounded-sm bg-primary/10 px-2 py-0.5 text-xs text-primary">
                        {roleName(n)}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">ไม่มีบทบาท</span>
                  )}
                  {u.aiAccessScope && (
                    <span className="rounded-sm bg-info/10 px-2 py-0.5 text-xs text-info">
                      {AI_SCOPE_LABEL[u.aiAccessScope]}
                    </span>
                  )}
                  {u.twoFactorEnabled && <StatusChip tone="success" label="2FA เปิดอยู่" />}
                </div>
              </TableCell>
              <TableCell className="text-center">
                <div className="flex justify-center gap-1.5">
                  <Button variant="outline" size="sm" render={<Link href={`/admin/users/${u.id}/roles`} />}>
                    แก้ไขบทบาท
                  </Button>
                  <Button variant="outline" size="sm" render={<Link href={`/admin/users/${u.id}/ai-access`} />}>
                    น้องวีบอท
                  </Button>
                  {showReset(u) && (
                    <Button variant="outline" size="sm" onClick={() => setResetTarget(u)}>
                      ปิด 2FA
                    </Button>
                  )}
                  {showDelete(u) && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      aria-label="ลบบัญชีผู้ใช้"
                      onClick={() => setDeleteTarget(u)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
            </TableBody>
          </Table>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="ลบบัญชีผู้ใช้"
        description={
          deleteTarget
            ? `ต้องการลบบัญชี "${nameOf(deleteTarget)}" ใช่หรือไม่? ใช้ล้างบัญชีที่ไม่ได้ใช้แล้ว (เช่น บัญชีทดสอบ) ถ้าบัญชีนี้ยังผูกกับพนักงานที่ทำงานอยู่ ต้องลบพนักงานคนนั้นก่อน`
            : undefined
        }
        destructive
        confirmLabel="ลบ"
        loading={deleteMut.isPending}
        onConfirm={confirmDelete}
      />

      <ConfirmDialog
        open={!!resetTarget}
        onOpenChange={(o) => !o && setResetTarget(null)}
        title="ปิด 2FA"
        description={
          resetTarget
            ? `ใช้เมื่อ ${nameOf(resetTarget)} ทำมือถือที่มีแอปยืนยันตัวตนหายและไม่มีรหัสสำรอง ระบบจะปิด 2FA และออกจากระบบทุกเครื่องของคนนี้ จากนั้นเขาเข้าระบบได้ด้วยรหัสผ่านอย่างเดียว ให้เขาเปิด 2FA ใหม่ที่หน้าโปรไฟล์`
            : undefined
        }
        confirmLabel="ปิด 2FA"
        loading={resetMut.isPending}
        onConfirm={confirmReset}
      />
    </div>
  );
}
