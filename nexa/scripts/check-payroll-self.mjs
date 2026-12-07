// Nobody may edit or pay their own payslip: both write paths must call the guard right after finding the record.
// Run: node --experimental-strip-types scripts/check-payroll-self.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/features/payroll/service.ts", import.meta.url), "utf8");
for (const fn of ["updatePayrollAdjustments", "markPaid"]) {
  const start = src.indexOf(`export async function ${fn}(`);
  assert.ok(start >= 0, `${fn} not found`);
  const next = src.indexOf("\nexport async function ", start + 10);
  const body = src.slice(start, next < 0 ? undefined : next);
  assert.match(body, /assertNotOwnPayslip\(companyId, record\.employeeId, session\)/, `${fn} must refuse the person's own payslip`);
  assert.ok(body.indexOf("assertNotOwnPayslip") < body.indexOf("prisma.$transaction") || !body.includes("prisma.$transaction"), `${fn}: guard must come before any write`);
}
console.log("payroll self check ok");
