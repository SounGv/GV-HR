import { z } from "zod";
import { updateSchemaOf } from "@/lib/zod-update";
import { calendarDate } from "@/lib/date-schema";
import { listQuerySchema } from "@/lib/api/pagination";
import { passwordSchema } from "@/lib/auth/password-policy";
import { DATA_URL_IMAGE_RE } from "@/lib/image-schema";
import { isAvatarPath } from "@/lib/avatar";

export const GENDERS = ["MALE", "FEMALE", "OTHER"] as const;
export const MARITAL = ["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"] as const;
export const EMPLOYMENT_TYPES = [
  "FULL_TIME",
  "PART_TIME",
  "CONTRACT",
  "INTERN",
  "PROBATION",
  "TEMPORARY",
  "DAILY_WORKER",
] as const;
export const EMPLOYEE_STATUSES = [
  "ACTIVE",
  "ON_LEAVE",
  "SUSPENDED",
  "TERMINATED",
  "RESIGNED",
] as const;
export const COMPENSATION_TYPES = ["MONTHLY", "DAILY", "HOURLY"] as const;

/** Empty string / null → undefined, then run inner schema. */
const optional = <T extends z.ZodTypeAny>(inner: T) =>
  z.preprocess((v) => (v === "" || v === null ? undefined : v), inner.optional());

const optionalDate = optional(calendarDate());
const optionalCuidLike = optional(z.string().uuid());
// Branch ids aren't validated as strict RFC4122 UUIDs — some seeded/legacy
// branch ids in this system use human-readable placeholders (e.g. the
// default HQ branch), same reasoning as qrBranchId in attendance/schema.ts.
const optionalBranchId = optional(z.string().trim().min(1).max(100));

const MAX_PAY = 10_000_000;
const PAY_TOO_BIG = "จำนวนเงินสูงเกินจริง ตรวจจำนวนเงินอีกครั้ง";

/** Dates of one employee that cannot be true: probation ending before the start of work, a birth date in the future. */
function checkEmployeeDates(
  d: { hireDate?: Date | null; probationEndDate?: Date | null; dateOfBirth?: Date | null },
  ctx: z.RefinementCtx,
) {
  if (d.hireDate && d.probationEndDate && d.probationEndDate < d.hireDate) {
    ctx.addIssue({ code: "custom", message: "วันสิ้นสุดทดลองงานต้องไม่ก่อนวันเริ่มงาน", path: ["probationEndDate"] });
  }
  if (d.dateOfBirth && d.dateOfBirth.getTime() > Date.now()) {
    ctx.addIssue({ code: "custom", message: "วันเกิดต้องไม่เป็นวันในอนาคต", path: ["dateOfBirth"] });
  }
}

export const employeeCreateSchema = z.object({
  employeeCode: z.string().trim().min(1, "ใส่รหัสพนักงาน").max(20),
  firstName: z.string().trim().min(1, "ใส่ชื่อ").max(120),
  lastName: z.string().trim().min(1, "ใส่นามสกุล").max(120),
  firstNameEn: optional(z.string().trim().max(120)),
  lastNameEn: optional(z.string().trim().max(120)),
  nickname: optional(z.string().trim().max(60)),
  // A form that loaded the photo from the API holds its short address; sending that back means "unchanged".
  avatarUrl: z.preprocess(
    (v) => (isAvatarPath(v) ? undefined : v),
    optional(z.string().max(3_000_000).regex(DATA_URL_IMAGE_RE, "ไฟล์ต้องเป็นรูปภาพ")),
  ),
  email: optional(z.string().trim().toLowerCase().email("อีเมลไม่ถูกต้อง")),
  phone: optional(z.string().trim().max(30)),

  gender: optional(z.enum(GENDERS)),
  dateOfBirth: optionalDate,
  nationalId: optional(z.string().trim().max(20)),
  maritalStatus: optional(z.enum(MARITAL)),

  branchId: optionalBranchId,
  departmentId: optionalCuidLike,
  positionId: optionalCuidLike,
  managerId: optionalCuidLike,
  costCenterId: optionalCuidLike,
  // On a manager: their reports' leave / OT / time-correction requests are announced to HR instead.
  approvalDelegatedToHr: z.boolean().default(false),

  employmentType: z.enum(EMPLOYMENT_TYPES).default("FULL_TIME"),
  status: z.enum(EMPLOYEE_STATUSES).default("ACTIVE"),
  hireDate: optionalDate,
  probationEndDate: optionalDate,
  terminationDate: optionalDate,

  compensationType: z.enum(COMPENSATION_TYPES).default("MONTHLY"),
  // The upper limit stops a slipped zero (or a pasted phone number) from overflowing the money column and failing the save.
  baseSalary: optional(z.coerce.number().min(0, "ต้องไม่ติดลบ").max(MAX_PAY, PAY_TOO_BIG)),
  dailyRate: optional(z.coerce.number().min(0, "ต้องไม่ติดลบ").max(MAX_PAY, PAY_TOO_BIG)),
  hourlyRate: optional(z.coerce.number().min(0, "ต้องไม่ติดลบ").max(MAX_PAY, PAY_TOO_BIG)),
  bankName: optional(z.string().trim().max(120)),
  bankAccountNo: optional(z.string().trim().max(40)),

  // ค่าลดหย่อนภาษีส่วนบุคคล
  taxSpouseNoIncome: z.coerce.boolean().default(false),
  taxChildrenStandard: optional(z.coerce.number().int().min(0).max(50)),
  taxChildrenEnhanced: optional(z.coerce.number().int().min(0).max(50)),
  taxParentCareCount: optional(z.coerce.number().int().min(0).max(4)),
  taxLifeInsurance: optional(z.coerce.number().min(0)),
  taxHealthInsurance: optional(z.coerce.number().min(0)),

  addressLine: optional(z.string().trim().max(255)),
  district: optional(z.string().trim().max(120)),
  province: optional(z.string().trim().max(120)),
  postalCode: optional(z.string().trim().max(10)),
});

export type EmployeeCreateInput = z.infer<typeof employeeCreateSchema>;
/** The create schema as the API uses it: the field rules plus the date checks across fields. */
export const employeeCreateChecked = employeeCreateSchema.superRefine(checkEmployeeDates);

/** For PATCH: "" or null means "clear this field" (stored as null); a missing key means "leave it alone". */
const clearable = <T extends z.ZodTypeAny>(inner: T) =>
  z.preprocess((v) => (v === null || (typeof v === "string" && v.trim() === "") ? null : v), inner.nullable().optional());

const clearableText = (max: number) => clearable(z.string().trim().max(max));

type ClearableKey =
  | "firstNameEn" | "lastNameEn" | "nickname" | "email" | "phone" | "gender" | "dateOfBirth" | "nationalId"
  | "maritalStatus" | "branchId" | "departmentId" | "positionId" | "managerId" | "costCenterId" | "hireDate"
  | "probationEndDate" | "terminationDate" | "bankName" | "bankAccountNo" | "addressLine" | "district"
  | "province" | "postalCode";

/** Typed against the create input: updateSchemaOf builds its shape dynamically, so its own inferred type is loose. */
export type EmployeeUpdateInput = Partial<Omit<EmployeeCreateInput, ClearableKey>> & {
  [K in ClearableKey]?: EmployeeCreateInput[K] | null;
};

/**
 * All fields optional for PATCH, with no create defaults (a body of `{ email }` must not reset status, type or
 * pay type), and with the fields a user can empty on the edit form (org links, dates, text) able to clear to null.
 */
export const employeeUpdateSchema = updateSchemaOf(employeeCreateSchema).extend({
  firstNameEn: clearableText(120),
  lastNameEn: clearableText(120),
  nickname: clearableText(60),
  email: clearable(z.string().trim().toLowerCase().email("อีเมลไม่ถูกต้อง")),
  phone: clearableText(30),
  gender: clearable(z.enum(GENDERS)),
  dateOfBirth: clearable(calendarDate()),
  nationalId: clearableText(20),
  maritalStatus: clearable(z.enum(MARITAL)),
  branchId: clearable(z.string().trim().min(1).max(100)),
  departmentId: clearable(z.string().uuid()),
  positionId: clearable(z.string().uuid()),
  managerId: clearable(z.string().uuid()),
  costCenterId: clearable(z.string().uuid()),
  hireDate: clearable(calendarDate()),
  probationEndDate: clearable(calendarDate()),
  terminationDate: clearable(calendarDate()),
  bankName: clearableText(120),
  bankAccountNo: clearableText(40),
  addressLine: clearableText(255),
  district: clearableText(120),
  province: clearableText(120),
  postalCode: clearableText(10),
}).superRefine(checkEmployeeDates) as unknown as z.ZodType<EmployeeUpdateInput>;

/** List query = base pagination + employee-specific filters. */
export const employeeListQuerySchema = listQuerySchema.extend({
  // Multi-select "แผนก" filter (MultiSelectField) — repeated ?departmentId=
  // keys; an empty array is normalized away before this schema sees it, same
  // as "not provided".
  departmentId: z.array(z.string().uuid()).min(1).optional(),
  // Multi-select "ตำแหน่ง" filter, same shape as the department one (repeated ?positionId=).
  positionId: z.array(z.string().uuid()).min(1).optional(),
  status: optional(z.enum(EMPLOYEE_STATUSES)),
  employmentType: optional(z.enum(EMPLOYMENT_TYPES)),
});
export type EmployeeListQuery = z.infer<typeof employeeListQuerySchema>;

export const EMPLOYEE_SORTABLE = [
  "employeeCode",
  "firstName",
  "hireDate",
  "createdAt",
  "status",
] as const;

// Username: lowercase letters/numbers/underscore/period, 3-32 chars — for employees
// with no company email. May start with a digit so the employee code (1001) can be the login.
const USERNAME_RE = /^[a-z0-9][a-z0-9_.]{2,31}$/;
const emptyToUndefined = (v: unknown) => (v === "" || v == null ? undefined : v);

/** HR creates a login account for an employee — needs at least one of
 * email/username as the login identifier (some employees have no email). */
export const employeeAccountSchema = z
  .object({
    email: z.preprocess(
      emptyToUndefined,
      z.string().trim().toLowerCase().email("อีเมลไม่ถูกต้อง").max(200).optional(),
    ),
    username: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(USERNAME_RE, "ชื่อผู้ใช้ใช้ได้เฉพาะตัวพิมพ์เล็ก ตัวเลข _ . ความยาว 3-32 ตัวอักษร")
        .optional(),
    ),
    password: passwordSchema,
  })
  .refine((d) => !!d.email || !!d.username, {
    message: "ใส่อีเมลหรือชื่อผู้ใช้อย่างน้อย 1 อย่าง",
    path: ["email"],
  });
export type EmployeeAccountInput = z.infer<typeof employeeAccountSchema>;

/** HR resets the password of an employee who already has a login account. */
export const employeePasswordResetSchema = z.object({
  password: passwordSchema,
});
export type EmployeePasswordResetInput = z.infer<typeof employeePasswordResetSchema>;

const emptyToNull = (v: unknown) => (v === "" ? null : v);

/**
 * HR edits an existing login: email and/or username (send "" or null to
 * clear one; leave a key out to keep it) and/or a new password (leave it out
 * to keep the old one). At least one login ID must remain — checked in the
 * service against the stored values.
 */
export const employeeAccountUpdateSchema = z.object({
  email: z.preprocess(emptyToNull, z.string().trim().toLowerCase().email("อีเมลไม่ถูกต้อง").max(200).nullable().optional()),
  username: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(USERNAME_RE, "ชื่อผู้ใช้ใช้ได้เฉพาะตัวพิมพ์เล็ก ตัวเลข _ . ความยาว 3-32 ตัวอักษร")
      .nullable()
      .optional(),
  ),
  password: z.preprocess(emptyToUndefined, passwordSchema.optional()),
});
export type EmployeeAccountUpdateInput = z.infer<typeof employeeAccountUpdateSchema>;
