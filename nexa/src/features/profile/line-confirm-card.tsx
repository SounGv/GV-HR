"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirmLineLink } from "./hooks";

/** The page after LINE: shows which GV One account gets which LINE account, and asks for consent before saving. */
export function LineConfirmCard({ employeeName, employeeCode, lineName }: { employeeName: string; employeeCode: string; lineName: string }) {
  const router = useRouter();
  const [agreed, setAgreed] = useState(false);
  const confirm = useConfirmLineLink();

  async function submit() {
    try {
      await confirm.mutateAsync();
      toast.success("เชื่อมต่อ LINE แล้ว จะได้รับการแจ้งเตือนทาง LINE ด้วย");
      router.replace("/profile");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("เชื่อมต่อ LINE"));
    }
  }

  return (
    <Card className="mx-auto max-w-md gap-4 p-5">
      <p className="text-lg font-semibold text-foreground">ยืนยันการเชื่อมต่อ LINE</p>
      <dl className="divide-y divide-border text-sm">
        <div className="flex justify-between gap-3 py-2">
          <dt className="text-muted-foreground">บัญชี GV One</dt>
          <dd className="text-right font-medium">{employeeName} · {employeeCode}</dd>
        </div>
        <div className="flex justify-between gap-3 py-2">
          <dt className="text-muted-foreground">บัญชี LINE</dt>
          <dd className="text-right font-medium">{lineName || "(ไม่มีชื่อ)"}</dd>
        </div>
      </dl>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>ยินยอมให้บริษัทส่งประกาศ แจ้งประชุม แจ้งประเมิน และคำขอที่รออนุมัติถึงฉันทาง LINE ยกเลิกได้เองทุกเมื่อในหน้าโปรไฟล์</span>
      </label>
      <Button type="button" className="min-h-12 bg-[#06C755] text-base font-semibold text-white hover:bg-[#06C755]/90" disabled={!agreed || confirm.isPending} onClick={submit}>
        {confirm.isPending && <Loader2 className="size-4 animate-spin" />}
        ยืนยันเชื่อมต่อ
      </Button>
      <p className="text-sm text-muted-foreground">ถ้าบัญชี LINE นี้เชื่อมกับพนักงานคนอื่นอยู่ ระบบจะแจ้งและไม่เชื่อมซ้ำ</p>
    </Card>
  );
}
