// Checks the bulk-approve runner for leave requests: order, stop at first failure, duplicates, the 100 limit.
// Run: node --experimental-strip-types scripts/check-leave-bulk-approve.mjs
import assert from "node:assert/strict";
import { BULK_APPROVE_MAX, runBulkApprove } from "../src/features/leave/bulk-approve.ts";

let n = 0;
const check = async (name, fn) => {
  await fn();
  n++;
  console.log(`ok  ${name}`);
};

await check("approves every request in order", async () => {
  const seen = [];
  const r = await runBulkApprove(["a", "b", "c"], async (id) => void seen.push(id));
  assert.deepEqual(seen, ["a", "b", "c"]);
  assert.deepEqual(r, { done: ["a", "b", "c"], failed: null, skipped: [] });
});
await check("stops at the first failure and leaves the rest untouched", async () => {
  const seen = [];
  const r = await runBulkApprove(["a", "b", "c", "d"], async (id) => {
    seen.push(id);
    if (id === "b") throw new Error("วันลาคงเหลือไม่พอ");
  });
  assert.deepEqual(seen, ["a", "b"]);
  assert.deepEqual(r, { done: ["a"], failed: { id: "b", message: "วันลาคงเหลือไม่พอ" }, skipped: ["c", "d"] });
});
await check("a failure on the first request approves nothing", async () => {
  const r = await runBulkApprove(["a", "b"], async () => {
    throw new Error("x");
  });
  assert.deepEqual(r.done, []);
  assert.deepEqual(r.skipped, ["b"]);
});
await check("the same id is approved once", async () => {
  const seen = [];
  await runBulkApprove(["a", "a", "b"], async (id) => void seen.push(id));
  assert.deepEqual(seen, ["a", "b"]);
});
await check("an empty selection does nothing", async () => {
  const r = await runBulkApprove([], async () => assert.fail("must not be called"));
  assert.deepEqual(r, { done: [], failed: null, skipped: [] });
});
await check("more than the limit is refused before anything is approved", async () => {
  const ids = Array.from({ length: BULK_APPROVE_MAX + 1 }, (_, i) => `id${i}`);
  let called = 0;
  await assert.rejects(() => runBulkApprove(ids, async () => void called++), RangeError);
  assert.equal(called, 0);
  const ok = await runBulkApprove(ids.slice(0, BULK_APPROVE_MAX), async () => {});
  assert.equal(ok.done.length, BULK_APPROVE_MAX);
});

console.log(`\n${n} checks passed`);
