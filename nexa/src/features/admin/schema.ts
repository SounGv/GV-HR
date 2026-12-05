import { z } from "zod";
import { ALL_PERMISSION_KEYS } from "@/config/permissions";
import { clearable } from "@/lib/zod-update";

const permissionKey = z.string().refine((k) => ALL_PERMISSION_KEYS.includes(k), {
  message: "มีสิทธิ์ที่ระบบไม่รู้จัก เปิดหน้านี้ใหม่แล้วเลือกอีกครั้ง",
});

export const roleCreateSchema = z.object({
  name: z.string().trim().min(1, "ใส่ชื่อบทบาท").max(60),
  description: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z.string().trim().max(200).optional(),
  ),
  permissions: z.array(permissionKey).default([]),
});
export type RoleCreateInput = z.infer<typeof roleCreateSchema>;

export const roleUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  // "" or null clears the description (stored as null); a missing key leaves it alone.
  description: clearable(z.string().trim().max(200)),
  permissions: z.array(permissionKey).optional(),
});
export type RoleUpdateInput = z.infer<typeof roleUpdateSchema>;

export const setUserRolesSchema = z.object({
  roleIds: z.array(z.string().uuid()),
});
export type SetUserRolesInput = z.infer<typeof setUserRolesSchema>;

export const setAiAccessGrantSchema = z.object({
  scope: z.enum(["TEAM", "DEPARTMENT", "COMPANY"]),
});
export type SetAiAccessGrantInput = z.infer<typeof setAiAccessGrantSchema>;
