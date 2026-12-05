import { z } from "zod";
import { calendarDate } from "@/lib/date-schema";
import { clearable, updateSchemaOf } from "@/lib/zod-update";

export const ASSET_STATUSES = ["AVAILABLE", "ASSIGNED", "REPAIR", "RETIRED"] as const;

const optional = <T extends z.ZodTypeAny>(inner: T) =>
  z.preprocess((v) => (v === "" || v === null ? undefined : v), inner.optional());

export const assetCreateSchema = z.object({
  assetCode: z.string().trim().min(1, "ใส่รหัสทรัพย์สิน").max(40),
  name: z.string().trim().min(1, "ใส่ชื่อ").max(200),
  category: z.string().trim().min(1, "ใส่หมวดหมู่").max(60),
  serialNumber: optional(z.string().trim().max(100)),
  status: z.enum(ASSET_STATUSES).default("AVAILABLE"),
  purchaseDate: optional(calendarDate()),
  purchasePrice: optional(z.coerce.number().min(0)),
  note: optional(z.string().trim().max(500)),
});
export type AssetCreateInput = z.infer<typeof assetCreateSchema>;

type AssetClearableKey = "serialNumber" | "purchaseDate" | "purchasePrice" | "note";
export type AssetUpdateInput = Partial<Omit<AssetCreateInput, AssetClearableKey>> & {
  [K in AssetClearableKey]?: AssetCreateInput[K] | null;
};
// Typed by hand: updateSchemaOf builds its shape dynamically, so its own inferred type is loose.
// Fields the edit form can empty parse to null so the stored value is cleared.
export const assetUpdateSchema = updateSchemaOf(assetCreateSchema).extend({
  serialNumber: clearable(z.string().trim().max(100)),
  purchaseDate: clearable(calendarDate()),
  purchasePrice: clearable(z.coerce.number().min(0)),
  note: clearable(z.string().trim().max(500)),
}) as unknown as z.ZodType<AssetUpdateInput>;

export const assetListQuerySchema = z.object({
  status: z.enum(ASSET_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
});
export type AssetListQuery = z.infer<typeof assetListQuerySchema>;

export const assignSchema = z.object({
  employeeId: z.string().uuid().nullable(),
});
export type AssignInput = z.infer<typeof assignSchema>;
