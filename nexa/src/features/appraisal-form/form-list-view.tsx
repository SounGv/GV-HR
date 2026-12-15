"use client";

import { PageActions } from "@/components/layout/page-chrome";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardList, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState, ErrorState, TableLoadingState } from "@/components/shared/states";
import { StatusChip, type StatusTone } from "@/components/shared/status-chip";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { useAppraisalForms, useCreateAppraisalForm, useDeleteAppraisalForm } from "./hooks";
import { STATUS_LABEL, type FormListItem, type FormStatus } from "./types";

const TONE: Record<FormStatus, StatusTone> = { DRAFT: "warning", PUBLISHED: "success", ARCHIVED: "neutral" };

/**
 * All appraisal forms, latest version of each. Creating asks first (same as rounds): a click used to write
 * “แบบประเมินใหม่” into the DB immediately and leave orphans when HR left without editing (audit 9 Dec 2026).
 */
export function FormListView() {
  const router = useRouter();
  const { can } = useAuth();
  const canCreate = can("campaign:create");
  const canDelete = can("campaign:delete");
  const { data, isLoading, isError, refetch } = useAppraisalForms();
  const create = useCreateAppraisalForm();
  const remove = useDeleteAppraisalForm();
  const [target, setTarget] = useState<FormListItem | null>(null);
  const [asking, setAsking] = useState(false);
  const creating = useRef(false);
  const forms = data?.data ?? [];

  async function confirmCreate() {
    if (creating.current) return;
    creating.current = true;
    try {
      const res = await create.mutateAsync("แบบประเมินใหม่");
      router.push(`/appraisal/forms/${res.data.id}`);
    } catch (err) {
      creating.current = false;
      setAsking(false);
      toast.error(err instanceof ApiError ? err.message : failText("สร้างแบบประเมิน"));
    }
  }

  async function confirmDelete() {
    if (!target) return;
    try {
      await remove.mutateAsync(target.id);
      toast.success("ลบฉบับร่างแล้ว");
      setTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ลบ"));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">แบบที่ใช้งานอยู่แก้ไม่ได้ ถ้าจะเปลี่ยนหัวข้อ ให้สร้างเวอร์ชันใหม่</p>
        {canCreate && (
          <PageActions>
            <Button className="h-11 md:h-9" onClick={() => setAsking(true)} disabled={create.isPending || create.isSuccess}>
              <Plus className="size-4" /> สร้างแบบประเมิน
            </Button>
          </PageActions>
        )}
      </div>

      {isError ? (
        <ErrorState onRetry={() => refetch()} />
      ) : isLoading ? (
        <TableLoadingState rows={4} />
      ) : forms.length === 0 ? (
        <EmptyState icon={ClipboardList} title="ยังไม่มีแบบประเมิน" description="กด “สร้างแบบประเมิน” เพื่อเริ่ม" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-14 text-center">ลำดับ</TableHead>
              <TableHead className="w-full">ชื่อแบบประเมิน</TableHead>
              <TableHead className="text-center">เวอร์ชัน</TableHead>
              <TableHead className="text-center">หัวข้อ</TableHead>
              <TableHead className="text-center">สถานะ</TableHead>
              <TableHead className="text-center">จัดการ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {forms.map((f, i) => (
              <TableRow key={f.id}>
                <TableCell className="text-center tabular-nums">{i + 1}</TableCell>
                <TableCell className="min-w-56 whitespace-normal">
                  <Link href={`/appraisal/forms/${f.id}`} className="font-medium break-words text-foreground hover:text-primary hover:underline">
                    {f.name}
                  </Link>
                </TableCell>
                <TableCell className="text-center tabular-nums">{f.version}</TableCell>
                <TableCell className="text-center tabular-nums">{f.questionCount}</TableCell>
                <TableCell className="text-center">
                  <StatusChip tone={TONE[f.status]} label={STATUS_LABEL[f.status]} />
                </TableCell>
                <TableCell className="text-center">
                  <div className="flex items-center justify-center gap-1">
                    <Button variant="ghost" size="icon" className="size-11 md:size-9" aria-label={`เปิดแบบประเมิน ${f.name}`} render={<Link href={`/appraisal/forms/${f.id}`} />}>
                      <Pencil className="size-4" />
                    </Button>
                    {canDelete && f.status === "DRAFT" && (
                      <Button variant="ghost" size="icon" className="size-11 md:size-9" aria-label={`ลบฉบับร่าง ${f.name}`} onClick={() => setTarget(f)}>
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
        open={asking}
        onOpenChange={(open) => !creating.current && setAsking(open)}
        title="สร้างแบบประเมินฉบับร่างใหม่"
        description="ยังไม่ใช้งานจนกว่าจะยืนยันใช้แบบนี้ — ถ้าออกโดยไม่บันทึก สามารถลบฉบับร่างได้จากรายการ"
        confirmLabel="สร้างแบบ"
        loading={create.isPending || create.isSuccess}
        onConfirm={confirmCreate}
      />

      <ConfirmDialog
        open={!!target}
        onOpenChange={(open) => !open && setTarget(null)}
        title="ลบฉบับร่างนี้?"
        description={target ? `ระบบจะลบ “${target.name}” ออก` : undefined}
        confirmLabel="ลบ"
        destructive
        onConfirm={confirmDelete}
        loading={remove.isPending}
      />
    </div>
  );
}
