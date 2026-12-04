// Screens in use must not read the old evaluation set (features/campaign, performance, competency... : F-30 to F-39).
// That set has no real data any more, so a screen reading it shows "—" or nothing. This is how the mobile score tile and the
// company calendar went blank (fixed 2026-12-04). The evaluation rounds in use live in features/appraisal-round.
//
// KNOWN lists the places that still read the old set on purpose: HR-024 in docs/PENDING_TASKS.md, held at the owner's word.
// - A file outside the old set that reads it and is not in KNOWN fails: read appraisal-round instead, or ask the owner and add it here and to HR-024.
// - A file in KNOWN that no longer reads the old set fails too: take it off the list (and off HR-024), so the list stays true.
// Run: node scripts/check-old-evaluation-set.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

const OLD_FEATURES = ["performance", "campaign", "evaluation-template", "evaluation-schedule", "calibration", "competency", "competency-category", "competency-matrix", "succession", "development-plan"];
const OLD_MODELS = [
  "evaluationCampaign", "evaluationCampaignCompetency", "evaluationParticipant", "evaluationResponse", "calibrationSession",
  "evaluationScheduleTemplate", "evaluationScheduleCompetency", "evaluationTemplate", "evaluationTemplateSection", "evaluationTemplateQuestion",
  "performanceReview", "competency", "competencyCategory", "positionCompetencyRequirement", "employeeCompetencyLevel",
  "successionPlan", "successionCandidate", "developmentPlan", "developmentItem",
];
// Pages, API routes and route tables that are the old set itself.
const OLD_PLACES = [
  ...OLD_FEATURES.map((f) => `features/${f}/`),
  "app/(app)/performance/",
  ...["calibration", "campaigns", "competencies", "competency-categories", "development-plans", "evaluation-schedules", "evaluation-templates", "performance", "succession"].map((r) => `app/api/${r}/`),
  "app/api/employees/[id]/competency-levels/",
  "app/api/positions/[id]/competency-requirements/",
  "components/mobile/mobile-performance-view.tsx",
  "config/mobile-routes.ts",
  "config/nav-icon-art.ts",
];

const KNOWN = {
  "app/(app)/employees/[id]/evaluation-history/page.tsx": "หน้าประวัติการประเมินพนักงาน",
  "app/(app)/employees/[id]/page.tsx": "ช่องว่างสมรรถนะในโปรไฟล์พนักงาน",
  "features/payroll/payslip-dialog.tsx": "สลิปเงินเดือน ส่วนผลประเมิน",
  "components/layout/mobile-bottom-nav.tsx": "ปุ่ม ประเมิน แถบล่างมือถือตอนไม่มีงานค้าง",
  "config/mobile-menu.ts": "เมนูมือถือ ประวัติและแผนพัฒนา",
  "features/help/guide-content.ts": "คู่มือ บรรทัดเมนู ประวัติและแผนพัฒนา",
  "app/(app)/ai-evaluation/page.tsx": "หน้า ai-evaluation พาไป /performance",
  "features/appraisal-round/detail-report-view.tsx": "ปุ่ม 9 Box Grid ในรายงานประเมิน",
  "features/report/evaluation-report-overview.tsx": "ลิงก์ 9 Box Grid ในภาพรวมรายงาน",
  "features/report/service.ts": "รายงาน สรุปผลประเมิน",
  "features/calendar/service.ts": "ปฏิทินองค์กร ยังรวมแคมเปญชุดเดิม (รอบชุดใหม่ขึ้นแล้ว)",
  "lib/ai/read-tools.ts": "น้องวีบอท เครื่องมือสถานะการประเมิน",
  "features/performance-import/import-view.tsx": "นำเข้าผลประเมิน",
  "features/performance-import/schema.ts": "นำเข้าผลประเมิน",
  "features/performance-import/service.ts": "นำเข้าผลประเมิน",
  "lib/ai/template-proposal.ts": "AI ออกแบบแบบประเมิน",
  "app/api/ai/template-designer/route.ts": "AI ออกแบบแบบประเมิน",
  "app/api/cron/evaluation-schedules/route.ts": "งานตั้งเวลาสร้างรอบของชุดเดิม",
};

const importRe = new RegExp(`from ["']@/features/(?:${OLD_FEATURES.join("|")})(?:/[^"']*)?["']`);
const modelRe = new RegExp(`\\b(?:prisma|tx|db)\\.(?:${OLD_MODELS.join("|")})\\b`);
const linkRe = /["'`]\/performance(?=[/"'`?])/;
const reasons = (s) => [importRe.test(s) && "import", modelRe.test(s) && "prisma model", linkRe.test(s) && "link to /performance"].filter(Boolean);

const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = path.join(d, f);
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
});

const reading = new Map();
for (const file of walk(src)) {
  const rel = path.relative(src, file).replaceAll("\\", "/");
  if (OLD_PLACES.some((p) => rel === p || rel.startsWith(p))) continue;
  const why = reasons(readFileSync(file, "utf8"));
  if (why.length) reading.set(rel, why);
}

const unknown = [...reading].filter(([f]) => !(f in KNOWN));
const stale = Object.keys(KNOWN).filter((f) => !reading.has(f));
for (const [f, why] of unknown) console.log(`FAIL new place reads the old evaluation set: ${f} (${why.join(", ")}). Read features/appraisal-round instead.`);
for (const f of stale) console.log(`FAIL ${f} no longer reads the old set: take it off KNOWN here and off HR-024.`);
if (unknown.length || stale.length) process.exit(1);
console.log(`ok  ${reading.size} known places still read the old evaluation set (HR-024); no new ones`);
