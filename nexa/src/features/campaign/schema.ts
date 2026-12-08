import { z } from "zod";
import { calendarDate } from "@/lib/date-schema";
import { DATA_URL_FILE_RE } from "@/lib/image-schema";

/** One evidence attach — same kinds as FileAttachField; size matches the client 1.2 MB cap. */
const campaignEvidenceUrl = z
  .string()
  .max(1_200_000, "ไฟล์มีขนาดใหญ่เกินไป")
  .refine(
    (v) => DATA_URL_FILE_RE.test(v) || /^https?:\/\//.test(v),
    "แนบได้เฉพาะรูปภาพ, PDF หรือ Word (หรือลิงก์ http(s))",
  );

/** Optional date field: the forms send "" for an empty box, which means "not set". */
const optionalCalendarDate = z.preprocess((v) => (v === "" || v === null ? undefined : v), calendarDate().optional());

const endNotBeforeStart = {
  message: "วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม",
  path: ["endDate"] as string[],
};

const competencyWeightSchema = z.object({
  competencyId: z.string().uuid(),
  weight: z.coerce.number().int().min(1, "1-5").max(5, "1-5"),
});

const raterTypesSchema = z
  .array(z.enum(["SELF", "MANAGER", "PEER", "UPWARD", "HR_EXEC"]))
  .min(1, "ต้องเลือกทิศทางการประเมินอย่างน้อย 1 แบบ");

const campaignCreateBaseSchema = z.object({
  name: z.string().trim().min(1, "กรุณาระบุชื่อแคมเปญ").max(200),
  cycle: z.string().trim().min(1, "กรุณาระบุรอบการประเมิน").max(40),
  startDate: calendarDate({ message: "กรุณาเลือกวันที่เริ่ม" }),
  endDate: calendarDate({ message: "กรุณาเลือกวันที่สิ้นสุด" }),
  acknowledgeDueDate: optionalCalendarDate,
  followUpDate: optionalCalendarDate,
  raterTypes: raterTypesSchema.default(["SELF", "MANAGER"]),
  // Mutually exclusive — a campaign either scores against the new Evaluation
  // Template (Section -> Question) or the legacy Competency list, never both.
  templateId: z.string().uuid().optional(),
  competencies: z.array(competencyWeightSchema).optional(),
  aiGenerated: z.boolean().optional(),
  aiRationale: z.string().max(2000).optional(),
  // "สร้างรอบใหม่จากรอบเดิม" lineage — set by cloneCampaign, never by the
  // client directly (not part of the create form).
  clonedFromId: z.string().uuid().optional(),
});

export const campaignCreateSchema = campaignCreateBaseSchema
  .refine((v) => !!v.templateId || (v.competencies && v.competencies.length > 0), {
    message: "ต้องเลือกแบบประเมิน (Template) หรือสมรรถนะอย่างน้อย 1 รายการ",
    path: ["competencies"],
  })
  .refine((v) => v.endDate >= v.startDate, endNotBeforeStart);
export type CampaignCreateInput = z.infer<typeof campaignCreateSchema>;

export const campaignUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  cycle: z.string().trim().min(1).max(40).optional(),
  startDate: calendarDate().optional(),
  endDate: calendarDate().optional(),
  acknowledgeDueDate: optionalCalendarDate,
  followUpDate: optionalCalendarDate,
  status: z.enum(["DRAFT", "ACTIVE", "CLOSED", "ARCHIVED"]).optional(),
  raterTypes: raterTypesSchema.optional(),
  competencies: z.array(competencyWeightSchema).min(1).optional(),
});
export type CampaignUpdateInput = z.infer<typeof campaignUpdateSchema>;

export const campaignListQuerySchema = z.object({
  status: z.enum(["DRAFT", "ACTIVE", "CLOSED", "ARCHIVED"]).optional(),
});
export type CampaignListQuery = z.infer<typeof campaignListQuerySchema>;

/** "สร้างรอบใหม่จากรอบเดิม" — see cloneCampaign in service.ts. */
export const cloneCampaignSchema = z
  .object({
    name: z.string().trim().min(1, "กรุณาระบุชื่อรอบใหม่").max(200),
    cycle: z.string().trim().min(1, "กรุณาระบุรอบการประเมิน").max(40),
    startDate: calendarDate({ message: "กรุณาเลือกวันที่เริ่ม" }),
    endDate: calendarDate({ message: "กรุณาเลือกวันที่สิ้นสุด" }),
    acknowledgeDueDate: optionalCalendarDate,
    followUpDate: optionalCalendarDate,
    // Which of the source campaign's competency categories to bring along —
    // omitted/empty means "all". Only meaningful for the legacy Competency
    // path; a Template-based source is always cloned in full (the template
    // itself is versioned, not filtered question-by-question).
    categoryIds: z.array(z.string().uuid()).optional(),
    raterTypes: raterTypesSchema.optional(),
    employeeIds: z.array(z.string().uuid()).optional(),
  })
  .refine((v) => v.endDate >= v.startDate, endNotBeforeStart);
export type CloneCampaignInput = z.infer<typeof cloneCampaignSchema>;

export const evaluationThresholdsSchema = z
  .object({
    evalThresholdUrgentMax: z.coerce.number().min(0).max(100),
    evalThresholdWatchMax: z.coerce.number().min(0).max(100),
    evalThresholdGoodMin: z.coerce.number().min(0).max(100),
  })
  .refine((v) => v.evalThresholdUrgentMax < v.evalThresholdWatchMax, {
    message: "เกณฑ์ 'ต้องแก้ไขเร่งด่วน' ต้องน้อยกว่าเกณฑ์ 'ต้องติดตาม'",
    path: ["evalThresholdWatchMax"],
  })
  .refine((v) => v.evalThresholdWatchMax < v.evalThresholdGoodMin, {
    message: "เกณฑ์ 'ต้องติดตาม' ต้องน้อยกว่าเกณฑ์ 'ดี/ดีเยี่ยม'",
    path: ["evalThresholdGoodMin"],
  });
export type EvaluationThresholdsInput = z.infer<typeof evaluationThresholdsSchema>;

const RATER_WEIGHT_KEYS = ["SELF", "MANAGER", "PEER", "UPWARD", "HR_EXEC"] as const;

/** Score weight (%) per rater type — see DEFAULT_RATER_WEIGHTS/computeAndStoreScore in service.ts. */
export const evaluationRaterWeightsSchema = z
  .object({
    SELF: z.coerce.number().min(0).max(100),
    MANAGER: z.coerce.number().min(0).max(100),
    PEER: z.coerce.number().min(0).max(100),
    UPWARD: z.coerce.number().min(0).max(100),
    HR_EXEC: z.coerce.number().min(0).max(100),
  })
  .refine((v) => Math.abs(RATER_WEIGHT_KEYS.reduce((sum, k) => sum + v[k], 0) - 100) < 0.01, {
    // No `path` — this is wrong about the whole object (the sum), not any
    // one field, so it shouldn't get attributed to MANAGER specifically if
    // this schema is ever wired to a form that surfaces per-field errors.
    message: "น้ำหนักรวมทุกประเภทต้องเท่ากับ 100",
  });
export type EvaluationRaterWeightsInput = z.infer<typeof evaluationRaterWeightsSchema>;

export const addParticipantsSchema = z.object({
  employeeIds: z.array(z.string().uuid()).min(1, "กรุณาเลือกพนักงานอย่างน้อย 1 คน"),
});
export type AddParticipantsInput = z.infer<typeof addParticipantsSchema>;

export const submitResponseSchema = z
  .object({
    // Legacy Competency-based path.
    scores: z
      .array(z.object({ competencyId: z.string().uuid(), score: z.coerce.number().min(1, "1-5").max(5, "1-5") }))
      .optional(),
    // New Template-based path — value is an option value (resolved to a
    // score server-side) or free text for LONG_TEXT questions.
    answers: z.array(z.object({ questionId: z.string(), value: z.string().max(2000) })).optional(),
    strengths: z.string().max(1000).optional(),
    improvements: z.string().max(1000).optional(),
    summary: z.string().max(1000).optional(),
    evidenceUrls: z.array(campaignEvidenceUrl).max(3, "แนบหลักฐานได้สูงสุด 3 ไฟล์").optional(),
  })
  .refine((v) => (v.scores && v.scores.length > 0) || (v.answers && v.answers.length > 0), {
    message: "กรุณาตอบคำถามอย่างน้อย 1 ข้อ",
    path: ["answers"],
  });
export type SubmitResponseInput = z.infer<typeof submitResponseSchema>;

/** Autosave draft — unlike submitResponseSchema, a partially-filled (or
 * even empty) draft is valid; nothing here is required or scored yet. */
export const saveDraftSchema = z.object({
  scores: z.array(z.object({ competencyId: z.string().uuid(), score: z.coerce.number().min(1).max(5) })).optional(),
  answers: z.array(z.object({ questionId: z.string(), value: z.string().max(2000) })).optional(),
  strengths: z.string().max(1000).optional(),
  improvements: z.string().max(1000).optional(),
  summary: z.string().max(1000).optional(),
  evidenceUrls: z.array(campaignEvidenceUrl).max(3, "แนบหลักฐานได้สูงสุด 3 ไฟล์").optional(),
});
export type SaveDraftInput = z.infer<typeof saveDraftSchema>;

export const requestReopenSchema = z.object({
  note: z.string().trim().min(1, "กรุณาระบุเหตุผลที่ต้องการแก้ไข").max(500),
});
export type RequestReopenInput = z.infer<typeof requestReopenSchema>;

export const rejectResultSchema = z.object({
  note: z.string().trim().min(1, "กรุณาระบุเหตุผลที่ไม่อนุมัติ").max(500),
});
export type RejectResultInput = z.infer<typeof rejectResultSchema>;

export const inviteRaterSchema = z.object({
  raterType: z.enum(["PEER", "UPWARD", "HR_EXEC"]),
  raterEmployeeIds: z.array(z.string().uuid()).min(1, "กรุณาเลือกผู้ประเมินอย่างน้อย 1 คน"),
});
export type InviteRaterInput = z.infer<typeof inviteRaterSchema>;

export const aiDesignerRequestSchema = z.object({
  scope: z.enum(["employee", "team", "department", "company"]),
  targetId: z.string().uuid().optional(),
  instruction: z.string().max(2000).optional(),
});
export type AiDesignerRequest = z.infer<typeof aiDesignerRequestSchema>;
