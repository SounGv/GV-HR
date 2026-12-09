// Expense receipts accept image or PDF (FileAttachField + file schema).
// Run: node scripts/check-expense-receipt.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (p) => readFileSync(join(root, p), "utf8");

const schema = read("src/features/expense/schema.ts");
assert.match(schema, /dataUrlFileOrHttpUrlSchema/);
assert.doesNotMatch(schema, /dataUrlOrHttpUrlSchema/);

for (const path of ["src/features/expense/expense-form-page.tsx", "src/features/expense/medical-claim-form.tsx"]) {
  const src = read(path);
  assert.match(src, /FileAttachField/);
  assert.doesNotMatch(src, /PhotoAttachField/);
}

const detail = read("src/app/(app)/expenses/[id]/page.tsx");
assert.match(detail, /ReceiptPreview|isImageReceipt/);
assert.match(detail, /เปิดไฟล์ใบเสร็จ/);

console.log("expense-receipt check ok");
