"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Undo2, X } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { useCancelLeave, useDecideLeave } from "./hooks";

/**
 * HR (leave:approve) cancels someone else's approved leave from the detail page (D1, 5 Dec 2026): the server allowed it
 * but no screen offered it. Visibility is computed by the page (`show`); cancelLeave re-checks every rule, gives the
 * days back and notifies the employee.
 */
export function LeaveHrCancelAction({
  id,
  employeeName,
  givesDaysBack,
  show,
}: {
  id: string;
  employeeName: string;
  /** Paid types only (deductsBalance): unpaid leave never took days from the balance. */
  givesDaysBack: boolean;
  show: boolean;
}) {
  const router = useRouter();
  const cancelMut = useCancelLeave();
  const [open, setOpen] = useState(false);

  if (!show) return null;

  async function confirmCancel() {
    try {
      await cancelMut.mutateAsync(id);
      toast.success(givesDaysBack ? "ยกเลิกใบลาแล้ว วันลาคืนเข้าสิทธิ์ของพนักงานแล้ว" : "ยกเลิกใบลาแล้ว");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setOpen(false);
      toast.error(err instanceof ApiError ? err.message : failText("ยกเลิกใบลา"));
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" className="text-destructive" disabled={cancelMut.isPending} onClick={() => setOpen(true)}>
        <Undo2 className="size-4" aria-hidden="true" /> ยกเลิกใบลา
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="ยกเลิกใบลาที่อนุมัติแล้ว?"
        description={
          givesDaysBack
            ? `วันลาจะคืนเข้าสิทธิ์ของ ${employeeName} และระบบจะแจ้งให้ ${employeeName} ทราบ`
            : `ระบบจะแจ้งให้ ${employeeName} ทราบ`
        }
        destructive
        confirmLabel="ยกเลิกใบลา"
        cancelLabel="ปิด"
        loading={cancelMut.isPending}
        onConfirm={confirmCancel}
      />
    </>
  );
}

/**
 * Approve/reject buttons for the leave detail page (/leave/[id]) — the page
 * a manager lands on from the "มีคำขอลารออนุมัติ" notification link. The
 * list view's own Approvals tab already has these, but that notification
 * bypasses the list entirely, and the detail page itself used to be
 * read-only: a manager tapping the notification had no way to act from
 * there and had to know to go find the request in the list instead.
 * Visibility (only render when this session can actually decide it) is
 * computed server-side by the page and passed down as `show`.
 */
export function LeaveDecideActions({ id, show }: { id: string; show: boolean }) {
  const router = useRouter();
  const decideMut = useDecideLeave();

  if (!show) return null;

  async function decide(action: "approve" | "reject") {
    try {
      await decideMut.mutateAsync({ id, action });
      toast.success(action === "approve" ? "อนุมัติแล้ว" : "ไม่อนุมัติคำขอแล้ว");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("บันทึกผล"));
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" disabled={decideMut.isPending} onClick={() => decide("reject")}>
        <X className="size-4" /> ไม่อนุมัติ
      </Button>
      <Button size="sm" disabled={decideMut.isPending} onClick={() => decide("approve")}>
        <Check className="size-4" /> อนุมัติ
      </Button>
    </div>
  );
}
