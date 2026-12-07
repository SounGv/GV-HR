// The branch QR must be signed: a bare branch id (which staff can read from their own profile) is not proof of being at the office.
// Run: node --experimental-strip-types scripts/check-branch-qr.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.JWT_ACCESS_SECRET = "check-secret-a";
const { signBranchQr, verifyBranchQr } = await import("../src/lib/branch-qr.ts");

const token = signBranchQr("branch-123");
assert.equal(verifyBranchQr(token), "branch-123", "a signed code gives back its branch id");
assert.equal(verifyBranchQr("branch-123"), null, "a bare branch id is refused");
assert.equal(verifyBranchQr("branch-123."), null, "an empty signature is refused");
assert.equal(verifyBranchQr(token.replace("branch-123", "branch-999")), null, "a signature for another branch is refused");
assert.equal(verifyBranchQr(token.slice(0, -1) + (token.endsWith("A") ? "B" : "A")), null, "an altered signature is refused");
process.env.JWT_ACCESS_SECRET = "check-secret-b";
assert.equal(verifyBranchQr(token), null, "a code signed with another key is refused");

const svc = readFileSync(new URL("../src/features/attendance/service.ts", import.meta.url), "utf8");
assert.match(svc, /verifyBranchQr\(scannedQr\)/, "the attendance service must verify the signature before trusting a scan");
const page = readFileSync(new URL("../src/app/(app)/branches/[id]/qr/page.tsx", import.meta.url), "utf8");
assert.match(page, /signBranchQr\(branch\.id\)/, "the printed QR must carry the signature");
console.log("branch qr ok");
