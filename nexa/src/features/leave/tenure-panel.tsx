"use client";

import { useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, ApiError, type Envelope } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { formatDate } from "@/lib/format";
import { TENURE_RULE_FROM_YEAR } from "./tenure-rule";
import type { TenurePlan } from "./tenure-service";

const BAND_LABEL: Record<string, string> = {
  "0": "0 วัน (ยังไม่ครบ 1 ปี)",
  "6": "6 วัน (ครบ 1 ปี)",
  "7": "7 วัน (ครบ 2 ปี)",
  "10": "10 วัน (ครบ 3 ปีขึ้นไป)",
};

/**
 * HR: sets everyone's annual leave from years of service (0 / 6 / 7 / 10 days). Always a preview first; nothing is
 * written until HR confirms, and a number HR typed by hand is never overwritten.
 */
export function TenurePanel({ year, onApplied }: { year: number; onApplied: () => void }) {
  const [plan, setPlan] = useState<TenurePlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [applying, setApplying] = useState(false);

  if (year < TENURE_RULE_FROM_YEAR) {
    return (
      <Card className="p-4 text-sm text-muted-foreground">
        สิทธิ์พักร้อนตามอายุงาน (0 / 6 / 7 / 10 วัน) ใช้กับปี {TENURE_RULE_FROM_YEAR + 543} เป็นต้นไป ปีนี้ใช้สิทธิ์ที่ HR ตั้งไว้ในตารางด้านล่าง
      </Card>
    );
  }

  async function preview() {
    setLoading(true);
    try {
      const res = await api.get<Envelope<TenurePlan>>(`/api/leave/tenure-entitlements?year=${year}`);
      setPlan(res.data);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ดูตัวอย่าง"));
    } finally {
      setLoading(false);
    }
  }

  const changes = plan ? plan.to_insert + plan.to_update : 0;

  async function apply() {
    if (!plan) return;
    setApplying(true);
    try {
      const res = await api.post<Envelope<{ inserted: number; updated: number }>>("/api/leave/tenure-entitlements", { year, expectedChanges: changes });
      toast.success(`เขียนสิทธิ์พักร้อนปี ${year + 543} แล้ว สร้าง ${res.data.inserted} แถว ปรับ ${res.data.updated} แถว`);
      setConfirming(false);
      setPlan(null);
      onApplied();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("เขียนสิทธิ์"));
      setConfirming(false);
    } finally {
      setApplying(false);
    }
  }

  return (
    <Card className="gap-3 p-4">
      <div>
        <h2 className="text-base font-semibold">คำนวณสิทธิ์พักร้อนตามอายุงาน ปี {year + 543}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          ครบ 1 ปี 6 วัน ครบ 2 ปี 7 วัน ครบ 3 ปีขึ้นไป 10 วัน นับจากวันเริ่มงานของแต่ละคน ถึงวันครบรอบแล้วได้เต็มจำนวนของกลุ่มใหม่ทันที
          ตัวเลขที่ HR พิมพ์เองในตารางไม่ถูกเขียนทับ ปุ่มนี้ดูตัวอย่างก่อน ยังไม่เขียนข้อมูล
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={preview} disabled={loading}>
          {loading ? "กำลังคำนวณ" : "ดูตัวอย่างก่อนเขียน"}
        </Button>
        <Button variant="outline" disabled={!plan || changes === 0} onClick={() => setConfirming(true)}>
          ยืนยันและเขียนสิทธิ์
        </Button>
      </div>

      {plan && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground tabular-nums">
            คำนวณ ณ วันที่ {formatDate(plan.asOf)} จากพนักงานที่ทำงานอยู่ {plan.matched} คน
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>กลุ่ม</TableHead>
                <TableHead className="text-right">จำนวนคน</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {["0", "6", "7", "10"].map((k) => (
                <TableRow key={k}>
                  <TableCell>{BAND_LABEL[k]}</TableCell>
                  <TableCell className="text-right tabular-nums">{plan.byDays[k] ?? 0}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <ul className="space-y-1 text-sm tabular-nums">
            <li className="flex items-center gap-2">
              <CircleCheck className="size-4 text-success" aria-hidden="true" />
              สร้างแถวใหม่ {plan.to_insert} ปรับแถวเดิม {plan.to_update} ตรงอยู่แล้ว {plan.unchanged}
            </li>
            {plan.skipped.manual > 0 && <li>ข้าม {plan.skipped.manual} คน ที่ HR พิมพ์สิทธิ์เองไว้แล้ว</li>}
            {plan.skipped.daily > 0 && <li>ข้าม {plan.skipped.daily} คน เพราะเป็นพนักงานรายวัน</li>}
            {plan.skipped.below_used > 0 && (
              <li className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <span>
                  ข้าม {plan.skipped.below_used} คน เพราะสิทธิ์ใหม่ต่ำกว่าวันที่ใช้ไปแล้ว ({plan.below_used_people.map((p) => p.code).join(", ")}) ให้ HR ตรวจเอง
                </span>
              </li>
            )}
            {plan.skipped.no_hire_date > 0 && (
              <li className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <span>
                  ข้าม {plan.skipped.no_hire_date} คน เพราะไม่มีวันเริ่มงาน ({plan.no_hire_date_people.map((p) => p.code).join(", ")}) เติมวันเริ่มงานในข้อมูลพนักงาน แล้วกด ดูตัวอย่าง อีกครั้ง
                </span>
              </li>
            )}
            {plan.previous_year_rows_without_new > 0 && (
              <li className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <span>
                  {plan.previous_year_rows_without_new} คนมีสิทธิ์พักร้อนปีก่อนแต่ยังไม่มีแถวปีนี้ ถ้าจะยกยอดวันที่เหลือ ให้สร้างสิทธิ์ปีใหม่ก่อน แล้วค่อยกดเขียนที่นี่
                </span>
              </li>
            )}
          </ul>

          {plan.sample_diff.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ตัวอย่างที่จะเปลี่ยน</TableHead>
                  <TableHead className="text-right">เดิม (วัน)</TableHead>
                  <TableHead className="text-right">ใหม่ (วัน)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {plan.sample_diff.map((s) => (
                  <TableRow key={s.code}>
                    <TableCell>
                      {s.name}
                      <span className="block text-xs text-muted-foreground">{s.code}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s.from ?? "ยังไม่มี"}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.to}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="เขียนสิทธิ์พักร้อนตามอายุงาน?"
        description={plan ? `ระบบจะสร้าง ${plan.to_insert} แถว และปรับ ${plan.to_update} แถว ของปี ${year + 543} ไม่แตะวันที่ใช้ไปแล้ว และบันทึกประวัติทุกแถว หลังจากนี้ระบบจะปรับให้เองเมื่อพนักงานครบรอบ` : undefined}
        confirmLabel="เขียนสิทธิ์"
        onConfirm={apply}
        loading={applying}
      />
    </Card>
  );
}
