import { z } from "zod";
import { EMPLOYMENT_TYPES } from "@/features/employee/schema";
import { dataUrlFileOrHttpUrlSchema } from "@/lib/image-schema";
import { clearable, updateSchemaOf } from "@/lib/zod-update";

export const JOB_STATUSES = ["OPEN", "CLOSED"] as const;
export const CANDIDATE_STAGES = [
  "APPLIED",
  "SCREENING",
  "INTERVIEW",
  "OFFER",
  "HIRED",
  "REJECTED",
] as const;

const optional = <T extends z.ZodTypeAny>(inner: T) =>
  z.preprocess((v) => (v === "" || v === null ? undefined : v), inner.optional());

export const jobCreateSchema = z.object({
  title: z.string().trim().min(1, "ใส่ชื่อตำแหน่ง").max(200),
  departmentId: optional(z.string().uuid()),
  description: optional(z.string().trim().max(2000)),
  location: optional(z.string().trim().max(120)),
  employmentType: z.enum(EMPLOYMENT_TYPES).default("FULL_TIME"),
  openings: z.coerce.number().int().min(1).default(1),
  status: z.enum(JOB_STATUSES).default("OPEN"),
});
export type JobCreateInput = z.infer<typeof jobCreateSchema>;
type JobClearableKey = "departmentId" | "description" | "location";
export type JobUpdateInput = Partial<Omit<JobCreateInput, JobClearableKey>> & {
  [K in JobClearableKey]?: JobCreateInput[K] | null;
};
// Typed by hand: updateSchemaOf builds its shape dynamically, so its own inferred type is loose.
// Fields the edit form can empty ("ไม่ระบุ" department, blank text) parse to null so the stored value is cleared.
export const jobUpdateSchema = updateSchemaOf(jobCreateSchema).extend({
  departmentId: clearable(z.string().uuid()),
  description: clearable(z.string().trim().max(2000)),
  location: clearable(z.string().trim().max(120)),
}) as unknown as z.ZodType<JobUpdateInput>;

export const jobListQuerySchema = z.object({
  status: z.enum(JOB_STATUSES).optional(),
});

export const candidateCreateSchema = z.object({
  jobPostingId: z.string().uuid("เลือกตำแหน่ง"),
  name: z.string().trim().min(1, "ใส่ชื่อ").max(200),
  email: optional(z.string().trim().toLowerCase().email("อีเมลไม่ถูกต้อง")),
  phone: optional(z.string().trim().max(30)),
  note: optional(z.string().trim().max(1000)),
  resumeUrl: z.preprocess((v) => (v === "" || v == null ? undefined : v), dataUrlFileOrHttpUrlSchema()),
  stage: z.enum(CANDIDATE_STAGES).default("APPLIED"),
});
export type CandidateCreateInput = z.infer<typeof candidateCreateSchema>;
type CandidateClearableKey = "email" | "phone" | "note" | "resumeUrl";
export type CandidateUpdateInput = Partial<Omit<CandidateCreateInput, CandidateClearableKey>> & {
  [K in CandidateClearableKey]?: CandidateCreateInput[K] | null;
};
// jobPostingId stays editable ("ตำแหน่งที่สมัคร" on the edit form); the service checks the job is in the same company.
export const candidateUpdateSchema = updateSchemaOf(candidateCreateSchema).extend({
  email: clearable(z.string().trim().toLowerCase().email("อีเมลไม่ถูกต้อง")),
  phone: clearable(z.string().trim().max(30)),
  note: clearable(z.string().trim().max(1000)),
  resumeUrl: clearable(dataUrlFileOrHttpUrlSchema()),
}) as unknown as z.ZodType<CandidateUpdateInput>;

export const candidateListQuerySchema = z.object({
  jobPostingId: optional(z.string().uuid()),
  stage: z.enum(CANDIDATE_STAGES).optional(),
});
