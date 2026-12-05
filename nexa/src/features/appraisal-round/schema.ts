import { z } from "zod";

const RATERS = ["SELF", "MANAGER", "PEER", "SUBORDINATE"] as const;
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "รูปแบบวันที่ไม่ถูกต้อง")
  // 2026-02-30 matches the pattern but is not a day; new Date() would move it to 2 March.
  // Written out here (not imported) because the check scripts load this file straight from node, which cannot resolve "@/".
  .refine((v) => {
    const [y, m, d] = v.split("-").map(Number);
    const real = new Date(Date.UTC(y, m - 1, d));
    return real.getUTCFullYear() === y && real.getUTCMonth() === m - 1 && real.getUTCDate() === d;
  }, "วันที่นี้ไม่มีอยู่จริง");

export const roundCreateSchema = z.object({
  name: z.string().trim().min(1, "ใส่ชื่อรอบ").max(200),
});

const pairSchema = z.object({ participantId: z.string().min(1), raterId: z.string().min(1), raterType: z.enum(RATERS) });

export const roundUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  formId: z.string().min(1).optional(),
  raterTypes: z.array(z.enum(RATERS)).max(4).optional(),
  // partialRecord: a preset sends only the perspectives it uses ({ MANAGER: 100 }); z.record over an enum would demand all four and answer 422.
  perspectiveWeights: z.partialRecord(z.enum(RATERS), z.number().int().min(0).max(100)).optional(),
  startDate: day.nullable().optional(),
  endDate: day.nullable().optional(),
  remind: z.boolean().optional(),
  notifyLine: z.boolean().optional(),
  participantIds: z.array(z.string().min(1)).max(2000).optional(),
  /** employeeId -> form id (null = the round's own form). Only people already in the round are changed. */
  participantForms: z.record(z.string().min(1), z.string().min(1).nullable()).optional(),
  /** Rater pairs HR set by hand (null = clear them). employeeId pairs; see applyRaterOverrides. */
  raterPairs: z
    .object({ add: z.array(pairSchema).max(5000), remove: z.array(pairSchema).max(5000), manualPeers: z.boolean().optional() })
    .nullable()
    .optional(),
});

/** "เลื่อนวันปิดรอบ" on a round that is already OPEN or SCHEDULED: a Bangkok calendar day (YYYY-MM-DD). */
export const endDateSchema = z.object({ endDate: day });

export const answersSchema = z.object({
  answers: z.array(z.object({ questionId: z.string().min(1), value: z.unknown(), note: z.string().max(2000).optional() })).max(200),
  submit: z.boolean().default(false),
});

export type RoundUpdateInput = z.infer<typeof roundUpdateSchema>;

export const settingsSchema = z.object({
  calcMode: z.enum(["WEIGHTED", "SIMPLE"]),
  bands: z.array(z.object({ label: z.string().trim().min(1).max(60), minPercent: z.number().min(0).max(100) })).max(10),
  approvalLevels: z.number().int().min(0).max(1),
  employeeSees: z.enum(["NEVER", "AFTER_PUBLISH"]),
  ackRequired: z.boolean(),
  ackDays: z.number().int().min(1).max(90).nullable(),
});

export const recurrenceSchema = z.object({
  name: z.string().trim().min(1, "ใส่ชื่อรอบ").max(200),
  frequency: z.enum(["MONTHLY", "QUARTERLY", "YEARLY"]),
  openDay: z.number().int(),
  closeDay: z.number().int(),
  formId: z.string().min(1, "เลือกแบบประเมิน"),
  preset: z.enum(["90", "180", "270", "360"]),
  departmentNames: z.array(z.string().max(200)).max(100).default([]),
  enabled: z.boolean().optional(),
});
export type RecurrenceInput = z.infer<typeof recurrenceSchema>;

export const adjustSchema = z.object({
  scorePercent: z.number().finite(),
  reason: z.string().max(1000),
});
export const revertSchema = z.object({ reason: z.string().max(1000) });

export const publishSchema = z.object({ participantIds: z.array(z.string().min(1)).max(2000).optional() });
