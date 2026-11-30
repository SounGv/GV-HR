"use client";

import { PageActions } from "@/components/layout/page-chrome";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, ClipboardList, Copy, Download, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState, ErrorState, TableLoadingState } from "@/components/shared/states";
import { StatusChip, type StatusTone } from "@/components/shared/status-chip";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api/client";
import { useCloneRound, useDeleteRound, useRounds } from "./hooks";
import { useStartNewRound } from "./overview-view";
import { THAI_MONTHS } from "./recurrence-rules";
import { ROUND_STATUS_LABEL, type RoundListItem, type RoundStatus } from "./types";

const TONE: Record<RoundStatus, StatusTone> = { DRAFT: "warning", SCHEDULED: "info", OPEN: "success", CLOSED: "neutral" };

/**
 * The quarter of the month the round is about when its name says so ("กันยายน 2569" is Q3 although it opens on 1 October),
 * otherwise the quarter of its start date; "-" when it has neither.
 */
const quarterOf = (name: string, iso: string | null) => {
  const hit = new RegExp(`(${THAI_MONTHS.join("|")})\\s*25\\d{2}`).exec(name);
  const month = hit ? THAI_MONTHS.indexOf(hit[1] as (typeof THAI_MONTHS)[number]) + 1 : iso ? Number(iso.slice(5, 7)) : 0;
  return month > 0 ? `Q${Math.floor((month - 1) / 3) + 1}` : "-";
};

const fmt = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)) : "-";

/** All appraisal rounds, newest first. A new round opens straight in the 5-step wizard. */
/** The list as a CSV file Excel opens (UTF-8 with a BOM so Thai reads right). */
function exportRounds(rounds: RoundListItem[]) {
  const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const head = ["วันที่เริ่ม", "ถึงวันที่", "ไตรมาส", "ชื่อรอบประเมิน", "แบบประเมิน", "รูปแบบ", "ผู้ถูกประเมิน", "ส่งแล้ว", "สถานะ"];
  const lines = [head.map(cell).join(",")];
  for (const r of rounds) {
    lines.push([r.startIso ?? "", r.endIso ?? "", quarterOf(r.name, r.startIso), r.name, r.formName, r.ratingType, r.participantCount, r.total > 0 ? `${r.submitted}/${r.total}` : "", ROUND_STATUS_LABEL[r.status]].map(cell).join(","));
  }
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "รอบประเมิน.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export function RoundListView() {
  const router = useRouter();
  const { can } = useAuth();
  const { data, isLoading, isError, refetch } = useRounds();
  const newRound = useStartNewRound();
  const remove = useDeleteRound();
  const clone = useCloneRound();
  const [target, setTarget] = useState<RoundListItem | null>(null);
  const rounds = data?.data ?? [];

  async function copyRound(r: RoundListItem) {
    try {
      const res = await clone.mutateAsync(r.id);
      toast.success("สร้างสำเนาเป็นฉบับร่างแล้ว ตั้งวันที่ใหม่ได้เลย");
      router.push(`/appraisal/rounds/${res.data.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "สร้างสำเนาไม่สำเร็จ");
    }
  }

  async function confirmDelete() {
    if (!target) return;
    try {
      await remove.mutateAsync(target.id);
      toast.success("ลบฉบับร่างแล้ว");
      setTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "ลบไม่สำเร็จ");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">สร้างรอบใน 4 ขั้น: ตั้งรอบ (แบบประเมินและวันเปิดปิด) เลือกคน จับคู่ผู้ประเมิน แล้วตรวจและเปิดรอบ</p>
        <PageActions>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-11 md:h-9" disabled={rounds.length === 0} onClick={() => exportRounds(rounds)}>
            <Download className="size-4" /> Export
          </Button>
          {can("campaign:update") && (
            <Link href="/appraisal/recurring" className={buttonVariants({ variant: "outline", className: "h-11 md:h-9" })}>
              <CalendarClock className="size-4" /> รอบอัตโนมัติ
            </Link>
          )}
          {can("campaign:create") && (
            <Button className="h-11 md:h-9" onClick={newRound.start} disabled={newRound.pending}>
              <Plus className="size-4" /> สร้างรอบประเมิน
            </Button>
          )}
          {newRound.dialog}
        </div>
        </PageActions>
      </div>

      {isError ? (
        <ErrorState onRetry={() => refetch()} />
      ) : isLoading ? (
        <TableLoadingState rows={4} />
      ) : rounds.length === 0 ? (
        <EmptyState icon={ClipboardList} title="ยังไม่มีรอบประเมิน" description="กด “สร้างรอบประเมิน” เพื่อเริ่ม (ต้องมีแบบประเมินที่ยืนยันใช้แล้วก่อน)" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>วันที่เริ่ม</TableHead>
              <TableHead>ถึงวันที่</TableHead>
              <TableHead className="text-center">ไตรมาส</TableHead>
              <TableHead className="w-full">ชื่อรอบประเมิน</TableHead>
              <TableHead>แบบประเมิน</TableHead>
              <TableHead className="text-center">รูปแบบ</TableHead>
              <TableHead className="text-center">ผู้ถูกประเมิน</TableHead>
              <TableHead className="text-center">ส่งแล้ว</TableHead>
              <TableHead className="text-center">สถานะ</TableHead>
              <TableHead className="text-center">ตั้งค่า</TableHead>
              <TableHead className="text-center">จัดการ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rounds.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="tabular-nums">{fmt(r.startIso)}</TableCell>
                <TableCell className="tabular-nums">{fmt(r.endIso)}</TableCell>
                <TableCell className="text-center tabular-nums">{quarterOf(r.name, r.startIso)}</TableCell>
                <TableCell className="whitespace-normal">
                  <Link href={`/appraisal/rounds/${r.id}`} className="font-medium break-words text-foreground hover:text-primary hover:underline">
                    {r.name}
                  </Link>
                </TableCell>
                <TableCell>{r.formName}</TableCell>
                <TableCell className="text-center tabular-nums">{r.ratingType}</TableCell>
                <TableCell className="text-center tabular-nums">{r.participantCount}</TableCell>
                <TableCell className="text-center tabular-nums">{r.total > 0 ? `${r.submitted}/${r.total}` : "-"}</TableCell>
                <TableCell className="text-center">
                  {r.isTemplate ? <StatusChip tone="info" label="แม่แบบ" /> : <StatusChip tone={TONE[r.status]} label={ROUND_STATUS_LABEL[r.status]} />}
                </TableCell>
                <TableCell className="text-center">
                  <Link href={`/appraisal/rounds/${r.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                    ตั้งค่ารอบประเมิน
                  </Link>
                </TableCell>
                <TableCell className="text-center">
                  <div className="flex items-center justify-center gap-1">
                    {can("campaign:create") && (
                      <Button variant="ghost" size="icon" className="size-9" aria-label={`สร้างรอบใหม่จาก ${r.name}`} disabled={clone.isPending} onClick={() => copyRound(r)}>
                        <Copy className="size-4" />
                      </Button>
                    )}
                    {can("campaign:delete") && r.status === "DRAFT" && (
                      <Button variant="ghost" size="icon" className="size-9" aria-label={`ลบฉบับร่าง ${r.name}`} onClick={() => setTarget(r)}>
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
        open={!!target}
        onOpenChange={(open) => !open && setTarget(null)}
        title="ลบฉบับร่างนี้?"
        description={target ? `“${target.name}” จะถูกลบ` : undefined}
        confirmLabel="ลบ"
        destructive
        onConfirm={confirmDelete}
        loading={remove.isPending}
      />
    </div>
  );
}
