import { StatusChip, type StatusTone } from "@/components/shared/status-chip";
import type { RequestStatus, StepStatus } from "./types";

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  PENDING: "รออนุมัติ",
  APPROVED: "อนุมัติแล้ว",
  REJECTED: "ไม่อนุมัติ",
  CANCELLED: "ยกเลิก",
};

const STATUS_TONE: Record<RequestStatus, StatusTone> = {
  PENDING: "warning",
  APPROVED: "success",
  REJECTED: "danger",
  CANCELLED: "neutral",
};

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  return <StatusChip tone={STATUS_TONE[status]} label={REQUEST_STATUS_LABEL[status]} />;
}

export const STEP_STATUS_LABEL: Record<StepStatus, string> = {
  PENDING: "รออนุมัติ",
  APPROVED: "อนุมัติแล้ว",
  REJECTED: "ไม่อนุมัติ",
};

export const STEP_DOT: Record<StepStatus, string> = {
  PENDING: "bg-muted-foreground/40",
  APPROVED: "bg-success",
  REJECTED: "bg-destructive",
};
