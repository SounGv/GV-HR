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

const STYLE: Record<AttendanceStatus, string> = {
  PRESENT: "bg-success/10 text-success",
  LATE: "bg-warning/10 text-warning",
  ABSENT: "bg-destructive/10 text-destructive",
  ON_LEAVE: "bg-info/10 text-info",
};

/** Same four statuses on the dark blue clock card: light chips so the word stays readable (the dot and the label still say which). */
const STYLE_ON_DARK: Record<AttendanceStatus, string> = {
  PRESENT: "bg-white/15 text-white",
  LATE: "bg-warning text-warning-foreground",
  ABSENT: "bg-white text-destructive",
  ON_LEAVE: "bg-white/15 text-white",
};

export function AttendanceStatusBadge({ status, onDark = false }: { status: AttendanceStatus; onDark?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-xs font-medium",
        onDark ? STYLE_ON_DARK[status] : STYLE[status],
      )}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {ATTENDANCE_STATUS_LABEL[status]}
    </span>
  );
}
