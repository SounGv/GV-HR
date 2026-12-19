-- Consent and link time for LINE notifications. Both nullable: existing links keep working and stay null.
ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "lineConsentAt" TIMESTAMP(3);
ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "lineLinkedAt" TIMESTAMP(3);
