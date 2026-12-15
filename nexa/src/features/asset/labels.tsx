import { StatusChip, type StatusTone } from "@/components/shared/status-chip";
import type { AssetStatus } from "./types";

export const ASSET_STATUS_LABEL: Record<AssetStatus, string> = {
  AVAILABLE: "ว่าง",
  ASSIGNED: "เบิกใช้",
  REPAIR: "ซ่อมบำรุง",
  RETIRED: "ปลดระวาง",
};

const TONE: Record<AssetStatus, StatusTone> = {
  AVAILABLE: "success",
  ASSIGNED: "info",
  REPAIR: "warning",
  RETIRED: "neutral",
};

export function AssetStatusBadge({ status }: { status: AssetStatus }) {
  return <StatusChip tone={TONE[status]} label={ASSET_STATUS_LABEL[status]} />;
}
