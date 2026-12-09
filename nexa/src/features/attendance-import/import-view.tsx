"use client";

import { useQueryClient } from "@tanstack/react-query";
import { GenericImportCenter } from "@/components/shared/generic-import-center";
import { importAttendanceApi } from "./api";
import { normalizeImportDate } from "./schema";

const HEADER_ALIASES: Record<string, string> = {
  รหัสพนักงาน: "employeeCode", รหัส: "employeeCode", employeecode: "employeeCode", code: "employeeCode",
  วันที่: "date", date: "date",
  เวลาเข้า: "clockIn", clockin: "clockIn",
  เวลาออก: "clockOut", clockout: "clockOut",
};

const COLUMN_LABEL: Record<string, string> = {
  employeeCode: "รหัส", date: "วันที่", clockIn: "เวลาเข้า (HH:MM)", clockOut: "เวลาออก (HH:MM)",
};

const COLUMNS = ["employeeCode", "date", "clockIn", "clockOut"];

/** Accept Excel-style `9:00` as well as `09:00`, and normalize onto the row before import. */
function padTime(raw: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function validateRow(data: Record<string, string>, seen: Set<string>): string | null {
  if (!data.employeeCode) return "ไม่มีรหัสพนักงาน";
  const date = normalizeImportDate(data.date ?? "");
  if (!date) return "วันที่ต้องเป็น YYYY-MM-DD หรือ ว/ด/ป เช่น 1/8/2026";
  data.date = date;
  const clockIn = data.clockIn ? padTime(data.clockIn) : null;
  if (!clockIn) return "เวลาเข้าต้องเป็น HH:MM";
  data.clockIn = clockIn;
  if (data.clockOut) {
    const clockOut = padTime(data.clockOut);
    if (!clockOut) return "เวลาออกต้องเป็น HH:MM";
    data.clockOut = clockOut;
  }
  const key = `${data.employeeCode}|${data.date}`;
  if (seen.has(key)) return "ซ้ำในไฟล์ (พนักงาน+วันที่)";
  seen.add(key);
  return null;
}

export function AttendanceImportView() {
  const qc = useQueryClient();
  return (
    <GenericImportCenter
      description="คอลัมน์: รหัสพนักงาน วันที่ (YYYY-MM-DD หรือ ว/ด/ป) เวลาเข้า (HH:MM) และเวลาออก (HH:MM ไม่บังคับ) ระบบเติมเฉพาะวันที่ยังไม่มีข้อมูลลงเวลา ไม่เขียนทับของเดิม"
      columns={COLUMNS}
      columnLabels={COLUMN_LABEL}
      headerAliases={HEADER_ALIASES}
      requiredColumns={["employeeCode", "date", "clockIn"]}
      validateRow={validateRow}
      templateHeaders="รหัสพนักงาน,วันที่,เวลาเข้า,เวลาออก"
      templateSample="2001,2026-08-01,09:00,18:00"
      templateFilename="attendance-import-template.csv"
      onImport={(rows) => importAttendanceApi(rows)}
      onSuccess={() => qc.invalidateQueries({ queryKey: ["attendance"] })}
    />
  );
}
