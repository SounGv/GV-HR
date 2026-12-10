"use client";

import { useMemo, useState } from "react";
import { Search, Users } from "lucide-react";
import { toast } from "sonner";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, ErrorState, TableLoadingState } from "@/components/shared/states";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { StatusChip } from "@/components/shared/status-chip";
import { useAuth } from "@/features/auth/auth-context";
import { failText } from "@/lib/fail-text";
import { formatDate } from "@/lib/format";

import { useDefaultShifts, useSetDefaultShifts, useTemplates } from "./hooks";

const NONE = "__none__";

/** Bangkok calendar date as YYYY-MM-DD, the zone the server counts days in. */
function todayBangkok() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/**
 * Standing shift per person. The day-by-day roster ("จัดตาราง") still wins; this fills the days
 * that have no roster entry, and the company default (09:00–18:00) applies to anyone with no
 * standing shift. Changes here move late and OT figures, so the page says so and a batch asks first.
 */
export function DefaultShiftView() {
  const { can } = useAuth();
  const canEdit = can("shift:update");

  const { data, isLoading, isError, refetch } = useDefaultShifts();
  const { data: tplData } = useTemplates();
  const templates = useMemo(() => tplData?.data ?? [], [tplData]);
  const rows = useMemo(() => data?.data ?? [], [data]);
  const setMut = useSetDefaultShifts();

  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkTemplate, setBulkTemplate] = useState("");
  /** First day every change on this page applies; days before it keep the shift they had. */
  const [from, setFrom] = useState(todayBangkok);
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** What the confirm dialog is asking about, copied when it opens (the pick list is cleared before it finishes closing). */
  const [pending, setPending] = useState<{ ids: string[]; templateId: string | null } | null>(null);

  const tplById = useMemo(() => new Map(templates.map((t) => [t.id, t])), [templates]);
  const departments = useMemo(
    () => [...new Set(rows.map((r) => r.department).filter((d): d is string => !!d))].sort((a, b) => a.localeCompare(b, "th")),
    [rows],
  );
  const noShiftCount = rows.filter((r) => !r.templateId).length;

  const shown = rows.filter((r) => {
    if (dept && r.department !== dept) return false;
    if (onlyEmpty && r.templateId) return false;
    const needle = q.trim().toLowerCase();
    return !needle || `${r.name} ${r.employeeCode}`.toLowerCase().includes(needle);
  });
  const allShownPicked = shown.length > 0 && shown.every((r) => picked.has(r.employeeId));

  function togglePick(id: string, on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function save(employeeIds: string[], input: { templateId?: string | null; saturdayFull?: boolean }, okText: string) {
    try {
      const res = await setMut.mutateAsync({ employeeIds, effectiveFrom: from, ...input });
      if (res.data.updated === 0) toast.info("ไม่มีอะไรเปลี่ยน กะที่เลือกตรงกับที่ใช้อยู่แล้ว");
      else toast.success(okText);
    } catch {
      toast.error(failText("บันทึกกะประจำ"));
    }
  }

  function changeShift(employeeId: string, value: string | null) {
    const templateId = !value || value === NONE ? null : value;
    void save([employeeId], { templateId }, templateId ? "ตั้งกะประจำแล้ว" : "ล้างกะประจำแล้ว ใช้ค่ากลาง 09:00–18:00");
  }

  function askBulk() {
    setPending({ ids: [...picked], templateId: bulkTemplate === NONE ? null : bulkTemplate });
    setConfirmOpen(true);
  }

  async function applyBulk() {
    if (!pending) return;
    await save(pending.ids, { templateId: pending.templateId }, `ตั้งกะประจำให้ ${pending.ids.length} คนแล้ว`);
    // `pending` stays set so the dialog keeps its text while it fades out.
    setConfirmOpen(false);
    setPicked(new Set());
    setBulkTemplate("");
  }

  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading) return <TableLoadingState rows={6} />;

  const pendingTpl = pending?.templateId ? tplById.get(pending.templateId) : null;
  const pendingCount = pending?.ids.length ?? 0;

  return (
    <div className="space-y-4">
      <Card className="gap-1 p-4">
        <p className="text-sm font-medium">ลำดับที่ระบบใช้คิดเวลาเข้างานของแต่ละวัน</p>
        <ol className="list-decimal space-y-0.5 pl-5 text-sm leading-relaxed text-muted-foreground">
          <li>กะที่ลงรายวันในหน้า จัดตาราง ใช้ก่อนเสมอ เช่น สลับกะ หรือทำงานวันหยุด</li>
          <li>กะประจำของคนนั้น (หน้านี้) ใช้ทุกวันทำงานที่ไม่มีกะรายวัน นับตั้งแต่วันที่มีผล วันก่อนหน้านั้นไม่เปลี่ยน</li>
          <li>ค่ากลางบริษัท 09:00–18:00 (เสาร์ครึ่งวัน 09:00–12:00 ยกเว้นพนักงานรายวัน) ใช้เมื่อไม่มีสองข้อบน</li>
        </ol>
        <p className="mt-1 text-sm font-medium text-warning">
          ต้องให้ HR ยืนยัน: กะประจำมีผลกับการคิดสาย OT และเงินเดือน วันเสาร์ยังใช้กติกาเดิมของบริษัท จนกว่าจะเลือก เสาร์เต็มกะ รายคน
        </p>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ค้นหาชื่อหรือรหัส"
            aria-label="ค้นหาพนักงาน"
            className="h-10 pl-8 max-md:h-11"
          />
        </div>
        <Select value={dept || NONE} onValueChange={(v) => setDept(!v || v === NONE ? "" : v)}>
          <SelectTrigger className="w-48 max-md:h-11" aria-label="แผนก">
            <SelectValue placeholder="ทุกแผนก" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>ทุกแผนก</SelectItem>
            {departments.map((d) => (
              <SelectItem key={d} value={d}>
                {d}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {canEdit && (
          <label className="flex items-center gap-2 text-sm">
            <span className="whitespace-nowrap text-muted-foreground">มีผลตั้งแต่วันที่</span>
            <Input
              type="date"
              value={from}
              onChange={(e) => e.target.value && setFrom(e.target.value)}
              aria-label="วันที่เริ่มใช้กะที่ตั้ง"
              className="h-10 w-44 max-md:h-11"
            />
          </label>
        )}
        <Button
          variant={onlyEmpty ? "default" : "outline"}
          size="sm"
          className="h-10 max-md:h-11"
          onClick={() => setOnlyEmpty((v) => !v)}
          aria-pressed={onlyEmpty}
        >
          ยังไม่ตั้งกะประจำ ({noShiftCount})
        </Button>
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={Users} title="ยังไม่มีพนักงานที่ทำงานอยู่" description="เพิ่มพนักงานที่หน้า พนักงาน ก่อน แล้วกลับมาตั้งกะประจำ" />
      ) : templates.length === 0 ? (
        <EmptyState title="ยังไม่มีกะการทำงาน" description="สร้างกะที่แท็บ จัดตาราง ปุ่ม สร้างกะ ก่อน แล้วกลับมาเลือกที่หน้านี้" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {canEdit && (
                <TableHead className="w-11">
                  <Checkbox
                    checked={allShownPicked}
                    onCheckedChange={(on) => {
                      setPicked((prev) => {
                        const next = new Set(prev);
                        for (const r of shown) {
                          if (on) next.add(r.employeeId);
                          else next.delete(r.employeeId);
                        }
                        return next;
                      });
                    }}
                    aria-label="เลือกทุกคนที่แสดง"
                  />
                </TableHead>
              )}
              <TableHead>พนักงาน</TableHead>
              <TableHead className="max-md:hidden">แผนก</TableHead>
              <TableHead className="min-w-44">กะประจำ</TableHead>
              <TableHead>เวลา</TableHead>
              <TableHead className="min-w-36">วันเสาร์</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((r) => {
              const tpl = r.templateId ? tplById.get(r.templateId) : null;
              return (
                <TableRow key={r.employeeId}>
                  {canEdit && (
                    <TableCell>
                      <Checkbox
                        checked={picked.has(r.employeeId)}
                        onCheckedChange={(on) => togglePick(r.employeeId, !!on)}
                        aria-label={`เลือก ${r.name}`}
                      />
                    </TableCell>
                  )}
                  <TableCell className="min-w-36 font-medium whitespace-normal break-words">
                    {r.name}
                    <span className="ml-1 text-sm text-muted-foreground">({r.employeeCode})</span>
                  </TableCell>
                  <TableCell className="max-md:hidden">{r.department ?? "-"}</TableCell>
                  <TableCell>
                    {canEdit ? (
                      <Select value={r.templateId ?? NONE} onValueChange={(v) => changeShift(r.employeeId, v)} disabled={setMut.isPending}>
                        <SelectTrigger className="w-full max-md:h-11" aria-label={`กะประจำของ ${r.name}`}>
                          <SelectValue placeholder="ไม่ตั้ง (ใช้ค่ากลาง)" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>ไม่ตั้ง (ใช้ค่ากลาง)</SelectItem>
                          {templates.map((t) => (
                            <SelectItem key={t.id} value={t.id}>
                              {t.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      (tpl?.name ?? "ไม่ตั้ง (ใช้ค่ากลาง)")
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {tpl ? (
                      `${tpl.startTime}–${tpl.endTime}`
                    ) : (
                      <StatusChip tone="warning" label="ใช้ค่ากลาง 09:00–18:00" />
                    )}
                    {r.effectiveFrom && <div className="text-xs text-muted-foreground">ตั้งแต่ {formatDate(r.effectiveFrom)}</div>}
                    {r.upcomingFrom && <div className="text-xs text-muted-foreground">เปลี่ยนอีกครั้ง {formatDate(r.upcomingFrom)}</div>}
                  </TableCell>
                  <TableCell>
                    {r.templateId && canEdit ? (
                      <Select
                        value={r.saturdayFull ? "full" : "half"}
                        onValueChange={(v) =>
                          void save([r.employeeId], { saturdayFull: v === "full" }, "เปลี่ยนวันเสาร์แล้ว ต้องให้ HR ยืนยัน")
                        }
                        disabled={setMut.isPending}
                      >
                        <SelectTrigger className="w-full max-md:h-11" aria-label={`วันเสาร์ของ ${r.name}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="half">ตามค่ากลาง</SelectItem>
                          <SelectItem value="full">เสาร์เต็มกะ</SelectItem>
                        </SelectContent>
                      </Select>
                    ) : r.templateId ? (
                      r.saturdayFull ? "เสาร์เต็มกะ" : "ตามค่ากลาง"
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {shown.length === 0 && (
              <TableRow>
                <TableCell colSpan={canEdit ? 6 : 5} className="py-10 text-center text-sm text-muted-foreground">
                  ไม่พบพนักงานที่ตรงกับคำค้น ลองพิมพ์คำสั้นลง หรือเลือก ทุกแผนก
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      )}

      {canEdit && picked.size > 0 && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3 shadow-md">
          <span className="text-sm font-medium">เลือก {picked.size} คน</span>
          <Select value={bulkTemplate} onValueChange={(v) => setBulkTemplate(v ?? "")}>
            <SelectTrigger className="w-56 max-md:h-11" aria-label="กะที่จะตั้งให้">
              <SelectValue placeholder="เลือกกะที่จะตั้งให้" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>ล้างกะประจำ (ใช้ค่ากลาง)</SelectItem>
              {templates.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name} {t.startTime}–{t.endTime}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button className="h-10 max-md:h-11" disabled={!bulkTemplate || picked.size > 100} onClick={askBulk}>
            ตั้งกะให้ที่เลือก
          </Button>
          <Button variant="ghost" className="h-10 max-md:h-11" onClick={() => setPicked(new Set())}>
            ล้างที่เลือก
          </Button>
          {picked.size > 100 && <span className="text-sm text-destructive">ตั้งได้ครั้งละไม่เกิน 100 คน</span>}
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={!pending?.templateId ? `ล้างกะประจำของ ${pendingCount} คน?` : `ตั้งกะประจำให้ ${pendingCount} คน?`}
        description={
          !pending?.templateId
            ? `ทุกคนที่เลือกจะกลับไปใช้ค่ากลาง 09:00–18:00 ตั้งแต่ ${formatDate(from)} วันก่อนหน้านั้นไม่เปลี่ยน มีผลกับการคิดสายและ OT ต้องให้ HR ยืนยัน`
            : `ทุกคนที่เลือกจะใช้ “${pendingTpl?.name ?? ""}” ${pendingTpl ? `${pendingTpl.startTime}–${pendingTpl.endTime}` : ""} ตั้งแต่ ${formatDate(from)} ทุกวันที่ไม่มีกะรายวัน วันก่อนหน้านั้นไม่เปลี่ยน มีผลกับการคิดสายและ OT ต้องให้ HR ยืนยัน`
        }
        confirmLabel="ยืนยันตั้งกะ"
        loading={setMut.isPending}
        onConfirm={applyBulk}
      />
    </div>
  );
}
