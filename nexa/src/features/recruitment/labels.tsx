import { StatusChip, type StatusTone } from "@/components/shared/status-chip";
import type { CandidateStage, JobStatus } from "./types";

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  OPEN: "เปิดรับสมัคร",
  CLOSED: "ปิดรับสมัคร",
};

export const CANDIDATE_STAGE_LABEL: Record<CandidateStage, string> = {
  APPLIED: "สมัครแล้ว",
  SCREENING: "คัดกรอง",
  INTERVIEW: "สัมภาษณ์",
  OFFER: "เสนองาน",
  HIRED: "รับเข้าทำงาน",
  REJECTED: "ไม่ผ่าน",
};

const STAGE_TONE: Record<CandidateStage, StatusTone> = {
  APPLIED: "neutral",
  SCREENING: "info",
  INTERVIEW: "warning",
  OFFER: "primary",
  HIRED: "success",
  REJECTED: "danger",
};

export function CandidateStageBadge({ stage }: { stage: CandidateStage }) {
  return <StatusChip tone={STAGE_TONE[stage]} label={CANDIDATE_STAGE_LABEL[stage]} />;
}
