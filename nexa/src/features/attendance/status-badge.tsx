import { StatusChip, TONE_ICON, type StatusTone } from "@/components/shared/status-chip";
import { cn } from "@/lib/utils";
import type { AttendanceStatus, AttendanceWorkMode } from "./types";

export const ATTENDANCE_STATUS_LABEL: Record<AttendanceStatus, string> = {
  PRESENT: "มาทำงาน",
  LATE: "มาสาย",
  ABSENT: "ขาดงาน",
  ON_LEAVE: "ลางาน",
};

export const WORK_MODE_LABEL: Record<AttendanceWorkMode, string> = {
  ONSITE: "สำนักงาน",
  WFH: "WFH",
  OUTSIDE: "นอกสถานที่",
};

const TONE: Record<AttendanceStatus, StatusTone> = {
  PRESENT: "success",
  LATE: "warning",
  ABSENT: "danger",
  ON_LEAVE: "info",
};

/** Same four statuses on the dark blue clock card: light chips so the word stays readable (the icon and the label still say which). */
const STYLE_ON_DARK: Record<AttendanceStatus, string> = {
  PRESENT: "bg-white/15 text-white",
  LATE: "bg-warning text-warning-foreground",
  ABSENT: "bg-white text-destructive",
  ON_LEAVE: "bg-white/15 text-white",
};

export function AttendanceStatusBadge({ status, onDark = false }: { status: AttendanceStatus; onDark?: boolean }) {
  if (!onDark) return <StatusChip tone={TONE[status]} label={ATTENDANCE_STATUS_LABEL[status]} />;
  const Icon = TONE_ICON[TONE[status]];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-xs font-semibold", STYLE_ON_DARK[status])}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {ATTENDANCE_STATUS_LABEL[status]}
    </span>
  );
}
