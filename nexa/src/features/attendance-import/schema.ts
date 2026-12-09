import { z } from "zod";

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;

const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function isRealYmd(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Normalize common Excel/CSV date strings onto YYYY-MM-DD (Gregorian).
 * Accepts `2026-08-01`, `2026/08/01`, and day-first `1/8/2026` / `01-08-2026`.
 * Buddhist-era years (e.g. 2569) are converted to C.E.
 */
export function normalizeImportDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  let y: number;
  let m: number;
  let d: number;

  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else {
    // Day-first (Thai Excel): D/M/YYYY or D-M-YYYY.
    const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
    if (!dmy) return null;
    d = Number(dmy[1]);
    m = Number(dmy[2]);
    y = Number(dmy[3]);
  }

  if (y > 2400) y -= 543;
  if (!isRealYmd(y, m, d) || y < 1900 || y > 2100) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/** YYYY-MM-DD that is a real calendar date between 1900 and 2100 (after normalizing Excel / พ.ศ. forms). */
const importDate = z.preprocess(
  (v) => (typeof v === "string" ? normalizeImportDate(v) ?? v.trim() : v),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ต้องเป็น YYYY-MM-DD หรือ ว/ด/ป เช่น 1/8/2026")
    .superRefine((v, ctx) => {
      const [y, m, d] = v.split("-").map(Number);
      if (!isRealYmd(y, m, d) || y < 1900 || y > 2100) {
        ctx.addIssue({ code: "custom", message: "วันที่ไม่ถูกต้อง หรือปีอยู่นอกช่วง 1900 ถึง 2100" });
      }
    }),
);

export const attendanceImportRowSchema = z.object({
  employeeCode: z.string().trim().min(1, "ใส่รหัสพนักงาน").max(20),
  date: importDate,
  clockIn: z.string().trim().regex(timeRe, "เวลาเข้าต้องเป็น HH:MM (00:00 ถึง 23:59)"),
  clockOut: z.preprocess(emptyToNull, z.string().trim().regex(timeRe, "เวลาออกต้องเป็น HH:MM (00:00 ถึง 23:59)").nullable().optional()),
});
export type AttendanceImportRow = z.infer<typeof attendanceImportRowSchema>;

export const attendanceImportPayloadSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1, "ไฟล์ไม่มีแถวข้อมูล ใส่ข้อมูลอย่างน้อย 1 แถวแล้วนำเข้าใหม่").max(2000, "เกิน 2000 แถว แบ่งไฟล์แล้วนำเข้าทีละส่วน"),
});

export const ATTENDANCE_IMPORT_COLUMNS = ["employeeCode", "date", "clockIn", "clockOut"] as const;
