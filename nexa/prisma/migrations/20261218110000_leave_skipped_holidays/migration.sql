-- Holidays skipped by a leave request (owner, 18 Dec 2026), saved so payroll splits a request across two periods the same way later.
-- Additive only: one column with an empty default, existing requests keep the old counting.
-- Run on the live database with `npx prisma migrate deploy` (DIRECT_URL) BEFORE deploying the code that reads this column.

-- AlterTable
ALTER TABLE "leave_requests" ADD COLUMN IF NOT EXISTS "skippedHolidays" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
