// Nobody may pay their own claim/loan or rewrite their own appraisal score.
// Run: node --experimental-strip-types scripts/check-self-money.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (p) => readFileSync(join(root, p), "utf8");
const fnBody = (src, name) => {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  const next = src.indexOf("\nexport async function ", start + 10);
  return src.slice(start, next < 0 ? undefined : next);
};

for (const [file, fn] of [
  ["src/features/expense/service.ts", "markExpensePaid"],
  ["src/features/company-loan/service.ts", "markLoanPaid"],
]) {
  const body = fnBody(read(file), fn);
  assert.match(body, /employeeId === session\.employeeId/, `${fn} must refuse the caller's own record`);
  assert.match(body, /Forbidden/, `${fn} must throw Forbidden`);
}

const adjust = read("src/features/appraisal-round/adjust-service.ts");
assert.match(adjust, /row\.employeeId === session\.employeeId/, "adjust load() must refuse the caller's own score");
assert.match(adjust, /Forbidden\("ปรับคะแนนของตัวเองไม่ได้/);
assert.match(fnBody(adjust, "adjustScore"), /load\(companyId, roundId, participantId, session\)/);
assert.match(fnBody(adjust, "revertAdjustment"), /load\(companyId, roundId, participantId, session\)/);

const results = read("src/features/appraisal-round/results-service.ts");
assert.match(results, /assertNotOwnPickedResults/, "approve/publish must refuse a picked list that includes the caller");
assert.match(results, /skipOwnEmployeeFilter/, "approve/publish must skip the caller unless they are the sole result-approver");
assert.match(fnBody(results, "approveResults"), /skipOwn/, "approve everyone must apply the skip-own filter");
assert.match(fnBody(results, "publishResults"), /skipOwn/, "publish everyone must apply the skip-own filter");
assert.match(results, /employeeId: \{ not: session\.employeeId \}/, "skip-own filter must exclude the caller when another approver exists");
assert.match(results, /campaign:approve/, "sole-HR escape hatch must key off campaign:approve");
assert.match(results, /isSoleResultApprover/, "sole-HR detection helper must exist");

const page = read("src/app/(app)/expenses/[id]/page.tsx");
assert.match(page, /canPay = canApprove && claim\.status === "APPROVED" && !own/);
const loan = read("src/features/company-loan/loan-detail-view.tsx");
assert.match(loan, /canPay = canApprove && loan\.status === "APPROVED" && !own/);

console.log("self-money check ok");
