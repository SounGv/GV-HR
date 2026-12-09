// Approver queue tabs use the same wording as the menu: รอคุณอนุมัติ (not bare รออนุมัติ).
// Status badges may still say รออนุมัติ. Run: node scripts/check-approval-tab-copy.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const files = [
  "src/features/leave/leave-view.tsx",
  "src/features/overtime/overtime-view.tsx",
  "src/features/attendance-correction/correction-view.tsx",
  "src/features/company-loan/loan-view.tsx",
  "src/features/expense/expense-view.tsx",
  "src/features/expense/medical-claims-view.tsx",
];

for (const rel of files) {
  const src = readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
  assert.match(src, /TabsTrigger value="approvals">รอคุณอนุมัติ<\/TabsTrigger>/, rel);
  assert.doesNotMatch(src, /TabsTrigger value="approvals">รออนุมัติ<\/TabsTrigger>/, rel);
}

{
  const mobile = readFileSync(new URL("../src/components/mobile/mobile-requests-view.tsx", import.meta.url), "utf8");
  assert.match(mobile, /รอคุณอนุมัติ/);
  assert.doesNotMatch(mobile, /^\s*รออนุมัติ\s*$/m);
}

console.log("approval tab copy check ok");
