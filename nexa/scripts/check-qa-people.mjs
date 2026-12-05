// Fixes from the people-module QA audit (5 Dec 2026): recruitment, assets, roles and the API's validation message.
// Each check names the trap it guards so it cannot come back unnoticed.
// Run: node --experimental-strip-types --no-warnings scripts/check-qa-people.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { clearable } from "../src/lib/zod-update.ts";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("1 เลื่อนสถานะ asks for a new stage and cannot confirm the stage the candidate is already in", () => {
  const view = read("src/features/recruitment/recruitment-view.tsx");
  assert.doesNotMatch(view, /setPendingStage\(c\.stage\)/, "opening the dialog pre-selects the current stage again, so confirm PATCHes nothing");
  assert.match(view, /confirmDisabled=\{[^}]*pendingStage === stageTarget\.stage/, "confirm must stay disabled until a different stage is chosen");
  assert.match(view, /<ConfirmDialog[\s\S]*?title="เลื่อนสถานะผู้สมัคร"[\s\S]*?<Select[\s\S]*?CANDIDATE_STAGES\.map[\s\S]*?<\/ConfirmDialog>/, "the stage dialog has no stage picker");
  const dialog = read("src/components/shared/confirm-dialog.tsx");
  assert.match(dialog, /children\?: ReactNode/, "ConfirmDialog no longer takes fields as children");
  assert.match(dialog, /disabled=\{loading \|\| confirmDisabled\}/, "ConfirmDialog ignores confirmDisabled");
});

check("3 a validation error names the problem instead of the generic red-field text", () => {
  const src = read("src/lib/api/response.ts");
  assert.match(src, /errorBody\("VALIDATION", validationMessage\(err\), err\.flatten\(\)\)/, "ZodError must use the first issue's message and keep details");
  assert.match(src, /function validationMessage[\s\S]*?err\.issues\[0\][\s\S]*?THAI_TEXT\.test\(first\)[\s\S]*?GENERIC_VALIDATION_MESSAGE/, "only a Thai issue message may reach staff; English Zod defaults fall back to the generic text");
});

check("4 editing a candidate keeps ตำแหน่งที่สมัคร and the job must be a live job of the same company", () => {
  const schema = read("src/features/recruitment/schema.ts");
  assert.doesNotMatch(schema, /candidateCreateSchema\.omit\(\{ jobPostingId: true \}\)/, "the update schema drops jobPostingId again");
  assert.match(schema, /candidateUpdateSchema = updateSchemaOf\(candidateCreateSchema\)/);
  const svc = read("src/features/recruitment/service.ts");
  const fn = /export async function updateCandidate[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.match(fn, /if \(input\.jobPostingId\)[\s\S]*?jobPosting\.findFirst\(\{\s*where: \{ id: input\.jobPostingId, companyId, deletedAt: null \}/, "a candidate could be moved to another company's or a deleted job");
});

check("5 clearing an optional field on edit saves null, while create still treats blank as not given", () => {
  const schema = z.object({ note: clearable(z.string().trim().max(10)) });
  assert.deepEqual(schema.parse({ note: "" }), { note: null }, "\"\" must clear the field");
  assert.deepEqual(schema.parse({ note: "   " }), { note: null }, "blank must clear the field");
  assert.deepEqual(schema.parse({ note: null }), { note: null });
  assert.deepEqual(schema.parse({}), {}, "a missing key must leave the field alone");
  assert.deepEqual(schema.parse({ note: " x " }), { note: "x" });

  const rec = read("src/features/recruitment/schema.ts");
  for (const f of ["departmentId", "description", "location", "email", "phone", "note", "resumeUrl"]) {
    assert.match(rec, new RegExp(`\\b${f}: clearable\\(`), `recruitment update schema: ${f} cannot be cleared`);
  }
  const asset = read("src/features/asset/schema.ts");
  for (const f of ["serialNumber", "purchaseDate", "purchasePrice", "note"]) {
    assert.match(asset, new RegExp(`\\b${f}: clearable\\(`), `asset update schema: ${f} cannot be cleared`);
  }
  const assetSvc = read("src/features/asset/service.ts");
  assert.match(/function toData[\s\S]*?\n}\n/.exec(assetSvc)?.[0] ?? "", /purchasePrice === null/, "a cleared price would be stored as Math.round(null) = 0");
  const admin = read("src/features/admin/schema.ts");
  assert.match(/roleUpdateSchema = z\.object\(\{[\s\S]*?\}\);/.exec(admin)?.[0] ?? "", /description: clearable\(/, "a role description cannot be cleared");
  const job = read("src/features/recruitment/job-form-page.tsx");
  assert.doesNotMatch(job, /=== NONE \? undefined/, "\"ไม่ระบุ\" department is sent as undefined and the old department stays");
});

check("6 deleting a job removes its candidates too, and lists/counts skip deleted rows", () => {
  const svc = read("src/features/recruitment/service.ts");
  const del = /export async function deleteJob[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.match(del, /\$transaction\(\[[\s\S]*?jobPosting\.update[\s\S]*?candidate\.updateMany\(\{\s*where: \{ jobPostingId: id, companyId, deletedAt: null \}/, "the job's candidates are not soft-deleted with it");
  const list = /export async function listCandidates[\s\S]*?\n}\n/.exec(svc)?.[0] ?? "";
  assert.match(list, /jobPosting: \{ deletedAt: null \}/, "candidates of a deleted job still show in the list");
  assert.match(svc, /_count: \{ select: \{ candidates: \{ where: \{ deletedAt: null \} \} \} \}/, "ผู้สมัคร count includes deleted candidates");
});

console.log(`\n${n} checks passed`);
