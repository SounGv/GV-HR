import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { EMPLOYMENT_TYPES } from "@/features/employee/schema";

export const REPORT_TYPES = [
  "employees",
  "attendance",
  "attendance_daily",
  "leave",
  "leave_detail",
  "overtime",
  "payroll",
  "expense",
  "performance",
  "appraisal_detail",
  "kpi",
  "okr",
  "training",
  "validation",
  "assets",
  "recruitment",
  "shift",
  "correction",
  "turnover",
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const REPORT_LABELS: Record<ReportType, string> = {
  employees: "ทำเนียบพนักงาน",
  attendance: "สรุปการลงเวลา (รายเดือน)",
  attendance_daily: "รายละเอียดการลงเวลา (รายวัน)",
  leave: "สรุปการลา (รายปี)",
  leave_detail: "รายการลา (ทีละใบ)",
  overtime: "สรุป OT (รายเดือน)",
  payroll: "สรุปเงินเดือน (รายงวด)",
  expense: "สรุปเบิกจ่าย (รายเดือน)",
  performance: "สรุปผลประเมิน",
  appraisal_detail: "ผลประเมินรายหัวข้อ",
  kpi: "สรุป KPI",
  okr: "สรุป OKR",
  training: "สรุปการอบรม",
  validation: "รายงานตรวจสอบข้อมูล",
  assets: "ทรัพย์สินที่ถือครอง",
  recruitment: "สรุปการสรรหา (รายตำแหน่ง)",
  shift: "สรุปการจัดกะ (รายเดือน)",
  correction: "สรุปคำขอแก้เวลา (รายเดือน)",
  turnover: "พนักงานเข้า-ออก",
};

/** Which reports take a month (YYYY-MM), a year (YYYY), or no period. */
export const REPORT_PERIOD_KIND: Record<ReportType, "month" | "year" | "none"> = {
  employees: "none",
  attendance: "month",
  attendance_daily: "month",
  leave: "year",
  leave_detail: "month",
  overtime: "month",
  payroll: "month",
  expense: "month",
  performance: "none",
  appraisal_detail: "none",
  kpi: "none",
  okr: "none",
  training: "none",
  validation: "month",
  assets: "none",
  recruitment: "none",
  shift: "month",
  correction: "month",
  turnover: "year",
};

const dateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "รูปแบบวันที่ต้องเป็น YYYY-MM-DD");

export const reportQuerySchema = z.object({
  type: z.enum(REPORT_TYPES).default("employees"),
  from: dateStr.optional(),
  to: dateStr.optional(),
  // Several types at once (daily + full-time + probation, say), sent as repeated ?employmentType= keys; absent means every type.
  employmentType: z.array(z.enum(EMPLOYMENT_TYPES)).min(1).optional(),
  // Multi-select (report-view.tsx's "แผนก"/"พนักงาน"/"สาขา"/"ศูนย์ต้นทุน"
  // pickers) — an empty array is normalized away before this schema ever
  // sees it (same as "not provided"), so `getReport` only has to handle
  // "absent" vs "one or more ids", never an explicit empty-array-means-all case.
  departmentId: z.array(z.string().uuid()).min(1).optional(),
  employeeId: z.array(z.string().uuid()).min(1).optional(),
  branchId: z.array(z.string().trim().min(1).max(100)).min(1).optional(),
  costCenterId: z.array(z.string().uuid()).min(1).optional(),
});
/**
 * `employeeWhere` is intentionally NOT part of `reportQuerySchema` (never
 * accepted from a user request body) — it's set in-process before `getReport`
 * runs, either by `/api/reports` itself (`teamScopeFilter`, restricting a
 * non-company-wide caller to their own team regardless of query params) or by
 * the AI Assistant's scoped tool caller (`src/lib/ai/scope.ts`, narrowing to
 * a manager's granted team/department).
 */
export type ReportQuery = z.infer<typeof reportQuerySchema> & {
  employeeWhere?: Prisma.EmployeeWhereInput;
  /**
   * attendance_daily only, never set from user input (same in-process-only
   * shape as employeeWhere). Default true. A caller that only reads a few
   * fields off each row (e.g. the dashboard's attendance-watch list, which
   * never shows who approved OT or who last edited a record) can set this to
   * false to skip the two extra resolveUserNames lookups entirely — real
   * DB round trips, not just unused object fields — since those are a
   * meaningful share of this report type's cost at the row counts it runs at.
   */
  includeNames?: boolean;
  /**
   * attendance (monthly summary) only, never set from user input. Someone with no scan in the period or in the
   * ABSENT_ACTIVITY_LOOKBACK_DAYS before it has not started using the clock-in app: their scan-based cells show "-"
   * and they are not counted absent. Off by default so a caller that scores the raw numbers (the KPI profiles) is unchanged.
   */
  maskNoScan?: boolean;
};
