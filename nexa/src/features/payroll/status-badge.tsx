import { StatusChip, type StatusTone } from "@/components/shared/status-chip";
import type { PayrollStatus } from "./types";

const LABEL: Record<PayrollStatus, string> = { DRAFT: "ฉบับร่าง", PAID: "จ่ายแล้ว" };
const TONE: Record<PayrollStatus, StatusTone> = { DRAFT: "warning", PAID: "success" };

export function PayrollStatusBadge({ status }: { status: PayrollStatus }) {
  return <StatusChip tone={TONE[status]} label={LABEL[status]} />;
}
