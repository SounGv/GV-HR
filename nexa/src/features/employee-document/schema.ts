import { z } from "zod";

const expiryDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "วันหมดอายุไม่ถูกต้อง")
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), "วันหมดอายุไม่ถูกต้อง")
  .nullable();

export const employeeDocumentCreateSchema = z.object({
  type: z.enum(["ID_CARD", "DEGREE", "CONTRACT", "WORK_PERMIT", "OTHER"]),
  label: z.string().trim().min(1, "ใส่ชื่อเอกสาร").max(200),
  // An uploaded file (data URL) or an http(s) link; anything else (e.g. a javascript: string) would become a clickable link.
  fileUrl: z
    .string()
    .min(1, "แนบไฟล์ก่อน")
    .max(3_000_000, "ไฟล์ใหญ่เกินไป เลือกไฟล์ที่เล็กกว่านี้")
    .refine(
      (v) =>
        /^https?:\/\//.test(v) ||
        (/^data:[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+;base64,/.test(v) && !/^data:(text\/html|image\/svg\+xml)/i.test(v)),
      "ต้องเป็นไฟล์ที่อัปโหลด หรือลิงก์ http(s) เท่านั้น",
    ),
  /** Date on the document (YYYY-MM-DD); left out or null = no expiry. */
  expiresAt: expiryDate.optional(),
});
export type EmployeeDocumentCreateInput = z.infer<typeof employeeDocumentCreateSchema>;

export const employeeDocumentExpirySchema = z.object({ expiresAt: expiryDate });
export type EmployeeDocumentExpiryInput = z.infer<typeof employeeDocumentExpirySchema>;
