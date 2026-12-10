-- Standing shift per employee, kept as history (additive: one new table, nothing existing is touched).
-- For a day with no shift_assignments row, the row with the latest effectiveFrom on or before that
-- day applies; templateId NULL means the company default. No row = the old behaviour.

-- CreateTable
CREATE TABLE "employee_default_shifts" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "templateId" TEXT,
    "effectiveFrom" DATE NOT NULL,
    "saturdayFull" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,

    CONSTRAINT "employee_default_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_default_shifts_companyId_idx" ON "employee_default_shifts"("companyId");

-- CreateIndex
CREATE INDEX "employee_default_shifts_templateId_idx" ON "employee_default_shifts"("templateId");

-- CreateIndex
CREATE UNIQUE INDEX "employee_default_shifts_employeeId_effectiveFrom_key" ON "employee_default_shifts"("employeeId", "effectiveFrom");

-- AddForeignKey
ALTER TABLE "employee_default_shifts" ADD CONSTRAINT "employee_default_shifts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_default_shifts" ADD CONSTRAINT "employee_default_shifts_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_default_shifts" ADD CONSTRAINT "employee_default_shifts_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "shift_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
