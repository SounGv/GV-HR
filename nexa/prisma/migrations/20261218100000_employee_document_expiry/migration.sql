-- Document expiry reminder (A4). Additive only: two nullable columns and one index on employee_documents.
-- Existing documents get NULL (no expiry date), so nothing is reminded until HR fills a date in.
-- Run on the live database with `npx prisma migrate deploy` (DIRECT_URL) BEFORE deploying the code that reads these columns.

-- AlterTable
ALTER TABLE "employee_documents" ADD COLUMN IF NOT EXISTS "expiresAt" DATE;
ALTER TABLE "employee_documents" ADD COLUMN IF NOT EXISTS "expiryReminderStage" INTEGER;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employee_documents_companyId_expiresAt_idx" ON "employee_documents"("companyId", "expiresAt");
