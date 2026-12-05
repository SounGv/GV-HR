"use client";

import { useState } from "react";
import { Check, Wallet, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";

/**
 * อนุมัติ / ไม่อนุมัติ / จ่ายแล้ว for one request on its detail page (expense claim, company loan). Notifications send
 * approvers straight to the detail page, so the page needs the same buttons as the list tabs (D9, 5 Dec 2026).
 *
 * The caller decides `canDecide` and `canPay` with the same rules as the API: the permission the route asks for, the
 * status the service accepts, and never approve on the viewer's own item. With neither, nothing is drawn.
 * Render it in PageHeaderBar `actions` (or PageActions): that goes to the band on a computer and to the row under the
 * header on a phone.
 */
export function DecisionActions({
  subject,
  summary,
  canDecide,
  canPay,
  onDecide,
  onPay,
  onDone,
}: {
  /** What is being decided, for dialog titles: "รายการเบิกจ่าย", "คำขอกู้เงินบริษัท". */
  subject: string;
  /** One line about the item shown in the dialogs: "สมชาย ใจดี (ชาย) · 1,200.00 บาท". */
  summary?: string;
  canDecide: boolean;
  canPay: boolean;
  onDecide: (action: "approve" | "reject", note?: string) => Promise<unknown>;
  onPay: () => Promise<unknown>;
  /** Called after a successful action, e.g. router.refresh() on a server-rendered page. */
  onDone?: () => void;
}) {
  const [busy, setBusy] = useState<null | "approve" | "reject" | "pay">(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [payOpen, setPayOpen] = useState(false);

  if (!canDecide && !canPay) return null;

  async function run(kind: "approve" | "reject" | "pay", work: () => Promise<unknown>, done: string, failVerb: string) {
    if (busy) return false;
    setBusy(kind);
    try {
      await work();
      toast.success(done);
      onDone?.();
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText(failVerb));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function confirmReject() {
    const ok = await run("reject", () => onDecide("reject", reason.trim() || undefined), "ไม่อนุมัติคำขอแล้ว", "บันทึกผล");
    if (ok) {
      setRejectOpen(false);
      setReason("");
    }
  }

  async function confirmPay() {
    const ok = await run("pay", onPay, "บันทึกการจ่ายแล้ว", "บันทึกการจ่าย");
    if (ok) setPayOpen(false);
  }

  return (
    <>
      {canDecide && (
        <>
          <Button variant="outline" size="sm" disabled={!!busy} onClick={() => setRejectOpen(true)}>
            <X className="size-4" /> ไม่อนุมัติ
          </Button>
          <Button
            size="sm"
            disabled={!!busy}
            onClick={() => run("approve", () => onDecide("approve"), "อนุมัติแล้ว", "บันทึกผล")}
          >
            <Check className="size-4" /> อนุมัติ
          </Button>
        </>
      )}
      {canPay && (
        <Button size="sm" disabled={!!busy} onClick={() => setPayOpen(true)}>
          <Wallet className="size-4" /> จ่ายแล้ว
        </Button>
      )}

      <ConfirmDialog
        open={rejectOpen}
        onOpenChange={(o) => {
          if (!o && busy) return;
          setRejectOpen(o);
          if (!o) setReason("");
        }}
        title={`ไม่อนุมัติ${subject}`}
        description={summary}
        destructive
        confirmLabel="ยืนยันไม่อนุมัติ"
        cancelLabel="ปิด"
        loading={busy === "reject"}
        onConfirm={confirmReject}
      >
        <div className="space-y-1.5">
          <Label htmlFor="decision-reject-reason">เหตุผล (ไม่บังคับ พนักงานจะเห็นพร้อมผลการพิจารณา)</Label>
          <Textarea
            id="decision-reject-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder="เช่น ใบเสร็จไม่ชัด แนบใหม่แล้วส่งอีกครั้ง"
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={payOpen}
        onOpenChange={(o) => {
          if (!o && busy) return;
          setPayOpen(o);
        }}
        title={`บันทึกว่าจ่าย${subject}นี้แล้ว`}
        description={summary ? `${summary} บันทึกแล้วย้อนกลับไม่ได้` : "บันทึกแล้วย้อนกลับไม่ได้"}
        confirmLabel="จ่ายแล้ว"
        cancelLabel="ปิด"
        loading={busy === "pay"}
        onConfirm={confirmPay}
      />
    </>
  );
}
