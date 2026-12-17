-- Off-site clock-out note (additive: one nullable column, no existing row or column is touched).
-- Filled by the server only when a clock-out happens outside the branch geofence.
-- Roll back: ALTER TABLE "attendance_records" DROP COLUMN "clockOutNote";

-- AlterTable
ALTER TABLE "attendance_records" ADD COLUMN IF NOT EXISTS "clockOutNote" TEXT;
