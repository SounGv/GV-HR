"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Check, X, Receipt, Wallet } from "lucide-react";
import { toast } from "sonner";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { EmptyState, ErrorState, NoEmployeeState, TableLoadingState } from "@/components/shared/states";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useAuth } from "@/features/auth/auth-context";
import { getInitials, formatCurrency, formatDate, displayName } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";

import { ExpenseStatusBadge, EXPENSE_CATEGORY_LABEL } from "./labels";
import {
  useExpenses,
  useCancelExpense,
  useDecideExpense,
  usePayExpense,
} from "./hooks";
import type { ExpenseClaim } from "./types";

const EXPENSE_TABS = ["me", "approvals", "pay"] as const;

function Requester({ r }: { r: ExpenseClaim }) {
  return (
    <div className="flex items-center gap-2">
      <Avatar className="size-8">
        {r.employee.avatarUrl && <AvatarImage src={r.employee.avatarUrl} alt={r.employee.firstName} />}
        <AvatarFallback className="bg-primary/10 text-xs text-primary">
          {getInitials(r.employee.firstName, r.employee.lastName)}
        </AvatarFallback>
      </Avatar>
      <span>{displayName(r.employee)}</span>
    </div>
  );
}

function TitleLink({ r }: { r: ExpenseClaim }) {
  return (
    <Link href={`/expenses/${r.id}`} className="font-medium break-words text-foreground hover:text-primary hover:underline">
      {r.title}
    </Link>
  );
}

/** @param defaultTab "approvals" opens the queue first (the home page's "รอคุณอนุมัติ" links here with ?view=approvals). */
export function ExpenseView({ defaultTab = "me" }: { defaultTab?: "me" | "approvals" }) {
  const { can } = useAuth();
  const canApprove = can("expense:approve");
  const router = useRouter();
  const searchParams = useSearchParams();
  const viewParam = searchParams.get("view");
  const wanted = (EXPENSE_TABS as readonly string[]).includes(viewParam ?? "")
    ? (viewParam as (typeof EXPENSE_TABS)[number])
    : defaultTab;
  const tab = canApprove ? (wanted === "approvals" || wanted === "pay" ? wanted : "me") : "me";

  return (
    <Tabs
      value={tab}
      onValueChange={(v) => router.replace(v === "me" ? "/expenses" : `/expenses?view=${v}`, { scroll: false })}
      className="space-y-4"
    >
      <TabsList>
        <TabsTrigger value="me">คำขอของฉัน</TabsTrigger>
        {canApprove && <TabsTrigger value="approvals">รอคุณอนุมัติ</TabsTrigger>}
        {canApprove && <TabsTrigger value="pay">รอจ่าย</TabsTrigger>}
      </TabsList>

      <TabsContent value="me">
        <MyClaims />
      </TabsContent>

      {canApprove && (
        <TabsContent value="approvals">
          <Approvals />
        </TabsContent>
      )}
      {canApprove && (
        <TabsContent value="pay">
          <ToPay />
        </TabsContent>
      )}
    </Tabs>
  );
}

function MyClaims() {
  const hasEmployee = !!useAuth().user.employee;
  const { data, isLoading, isError, error, refetch } = useExpenses("me");
  const cancelMut = useCancelExpense();
  const [cancelTarget, setCancelTarget] = useState<ExpenseClaim | null>(null);
  const claims = data?.data ?? [];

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
        <h2 className="text-sm font-semibold text-foreground">ประวัติการเบิกจ่าย</h2>
        {hasEmployee && (
          <Button size="sm" render={<Link href="/expenses/new" />}>
            <Plus className="size-4" /> ขอเบิกจ่าย
          </Button>
        )}
      </div>

      {!hasEmployee ? (
        <NoEmployeeState />
      ) : isError ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <TableLoadingState rows={4} />
      ) : claims.length === 0 ? (
        <EmptyState icon={Receipt} title="ยังไม่มีรายการเบิกจ่าย" description="กด ขอเบิกจ่าย ด้านบนเพื่อเริ่ม" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>วันที่</TableHead>
              <TableHead className="w-full">เรื่อง</TableHead>
              <TableHead>หมวด</TableHead>
              <TableHead className="text-right">จำนวนเงิน</TableHead>
              <TableHead className="text-center">สถานะ</TableHead>
              <TableHead className="text-center">จัดการ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {claims.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="tabular-nums">{formatDate(r.expenseDate)}</TableCell>
                <TableCell className="whitespace-normal">
                  <TitleLink r={r} />
                </TableCell>
                <TableCell>{EXPENSE_CATEGORY_LABEL[r.category]}</TableCell>
                <TableCell className="text-right tabular-nums">{formatCurrency(r.amount)}</TableCell>
                <TableCell className="text-center">
                  <ExpenseStatusBadge status={r.status} />
                </TableCell>
                <TableCell className="text-center">
                  {r.status === "PENDING" && (
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setCancelTarget(r)}>
                      ยกเลิก
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <ConfirmDialog
        open={!!cancelTarget}
        onOpenChange={(o) => !o && setCancelTarget(null)}
        title="ยกเลิกรายการเบิกจ่าย"
        description={cancelTarget ? `ต้องการยกเลิก “${cancelTarget.title}” ใช่หรือไม่?` : undefined}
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
  const { data, isLoading, isError, refetch } = useExpenses("team", "PENDING");
  const decideMut = useDecideExpense();
  const claims = data?.data ?? [];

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
  if (claims.length === 0) {
    return (
      <EmptyState
        icon={Check}
        title="ไม่มีรายการรอคุณอนุมัติ"
        description="รายการเบิกจ่ายของทีมที่รอการอนุมัติจะแสดงที่นี่"
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>วันที่</TableHead>
          <TableHead>ผู้ขอ</TableHead>
          <TableHead className="w-full">เรื่อง</TableHead>
          <TableHead>หมวด</TableHead>
          <TableHead className="text-right">จำนวนเงิน</TableHead>
          <TableHead className="text-center">จัดการ</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {claims.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="tabular-nums">{formatDate(r.expenseDate)}</TableCell>
            <TableCell>
              <Requester r={r} />
            </TableCell>
            <TableCell className="whitespace-normal">
              <TitleLink r={r} />
              {r.description && <p className="text-xs break-words text-muted-foreground">{r.description}</p>}
            </TableCell>
            <TableCell>{EXPENSE_CATEGORY_LABEL[r.category]}</TableCell>
            <TableCell className="text-right tabular-nums">{formatCurrency(r.amount)}</TableCell>
            <TableCell className="text-center">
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
  );
}

function ToPay() {
  const { user } = useAuth();
  const { data, isLoading, isError, refetch } = useExpenses("all", "APPROVED");
  const payMut = usePayExpense();
  const myId = user.employee?.id;
  const claims = (data?.data ?? []).filter((r) => r.employee.id !== myId);

  async function pay(id: string) {
    try {
      await payMut.mutateAsync(id);
      toast.success("บันทึกการจ่ายแล้ว");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("บันทึกการจ่าย"));
    }
  }

  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading) return <TableLoadingState rows={4} />;
  if (claims.length === 0) {
    return (
      <EmptyState
        icon={Wallet}
        title="ไม่มีรายการรอจ่าย"
        description="รายการที่อนุมัติแล้วและรอการจ่ายเงินจะแสดงที่นี่"
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>วันที่</TableHead>
          <TableHead>ผู้ขอ</TableHead>
          <TableHead className="w-full">เรื่อง</TableHead>
          <TableHead>หมวด</TableHead>
          <TableHead className="text-right">จำนวนเงิน</TableHead>
          <TableHead className="text-center">จัดการ</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {claims.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="tabular-nums">{formatDate(r.expenseDate)}</TableCell>
            <TableCell>
              <Requester r={r} />
            </TableCell>
            <TableCell className="whitespace-normal">
              <TitleLink r={r} />
            </TableCell>
            <TableCell>{EXPENSE_CATEGORY_LABEL[r.category]}</TableCell>
            <TableCell className="text-right tabular-nums">{formatCurrency(r.amount)}</TableCell>
            <TableCell className="text-center">
              <Button size="sm" disabled={payMut.isPending} onClick={() => pay(r.id)}>
                <Wallet className="size-4" /> จ่ายแล้ว
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
