import { StatusChip, type StatusTone } from "@/components/shared/status-chip";
import type { EnrollmentStatus } from "./types";

export const ENROLLMENT_STATUS_LABEL: Record<EnrollmentStatus, string> = {
  ENROLLED: "ลงทะเบียนแล้ว",
  COMPLETED: "เรียนจบ",
  CANCELLED: "ยกเลิก",
};

const TONE: Record<EnrollmentStatus, StatusTone> = {
  ENROLLED: "primary",
  COMPLETED: "success",
  CANCELLED: "neutral",
};

export function EnrollmentStatusBadge({ status }: { status: EnrollmentStatus }) {
  return <StatusChip tone={TONE[status]} label={ENROLLMENT_STATUS_LABEL[status]} />;
}
