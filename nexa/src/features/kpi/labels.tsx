import { StatusChip, type StatusTone } from "@/components/shared/status-chip";
import type { GoalStatus, GoalType } from "./types";

export const GOAL_STATUS_LABEL: Record<GoalStatus, string> = {
  NOT_STARTED: "ยังไม่เริ่ม",
  IN_PROGRESS: "กำลังดำเนินการ",
  AT_RISK: "เสี่ยงไม่สำเร็จ",
  COMPLETED: "สำเร็จแล้ว",
  CANCELLED: "ยกเลิก",
};

export const GOAL_TYPE_LABEL: Record<GoalType, string> = {
  KPI: "KPI",
  OKR: "OKR",
};

const STATUS_TONE: Record<GoalStatus, StatusTone> = {
  NOT_STARTED: "neutral",
  IN_PROGRESS: "primary",
  AT_RISK: "warning",
  COMPLETED: "success",
  CANCELLED: "danger",
};

export function GoalStatusBadge({ status }: { status: GoalStatus }) {
  return <StatusChip tone={STATUS_TONE[status]} label={GOAL_STATUS_LABEL[status]} />;
}
