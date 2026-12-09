// Checks what the free backup AI is sent and how its answer is shown.
// Run: node --experimental-strip-types scripts/check-backup-ai.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BACKUP_MAX_QUESTION, BACKUP_NOTE, BACKUP_SYSTEM_PROMPT, backupQuestion, backupReply } from "../src/features/ai/backup-ai.ts";

let n = 0;
const check = (name, fn) => {
  fn();
  n++;
  console.log(`ok  ${name}`);
};

check("only the newest typed question is sent, never earlier turns (they may hold employee data from the main AI)", () => {
  const q = backupQuestion({
    hasAttachments: false,
    messages: [
      { role: "user", content: "ใครมาสายวันนี้" },
      { role: "assistant", content: "สมชาย ใจดี สาย 12 นาที" },
      { role: "user", content: "ขั้นตอนขอลาป่วยทำยังไง" },
    ],
  });
  assert.equal(q, "ขั้นตอนขอลาป่วยทำยังไง");
  assert.ok(!String(q).includes("สมชาย"));
});

check("attached files stop the backup from being used", () => {
  assert.equal(backupQuestion({ hasAttachments: true, messages: [{ role: "user", content: "ช่วยดูไฟล์" }] }), null);
});

check("no typed question means nothing is sent", () => {
  assert.equal(backupQuestion({ hasAttachments: false, messages: [] }), null);
  assert.equal(backupQuestion({ hasAttachments: false, messages: [{ role: "assistant", content: "สวัสดี" }] }), null);
  assert.equal(backupQuestion({ hasAttachments: false, messages: [{ role: "user", content: "   " }] }), null);
});

check("a very long question is cut to the limit", () => {
  const q = backupQuestion({ hasAttachments: false, messages: [{ role: "user", content: "ก".repeat(BACKUP_MAX_QUESTION + 500) }] });
  assert.equal(q.length, BACKUP_MAX_QUESTION);
});

check("every backup answer says who answered, and an empty answer is not shown", () => {
  assert.equal(backupReply("ยื่นใบลาที่เมนูลางาน"), `ยื่นใบลาที่เมนูลางาน\n\n${BACKUP_NOTE}`);
  assert.equal(backupReply("  "), null);
  assert.equal(backupReply(null), null);
  assert.equal(backupReply(undefined), null);
});

check("the instructions say the backup sees no company data and cannot act, and point data questions at the quick buttons", () => {
  assert.ok(BACKUP_SYSTEM_PROMPT.includes("มองไม่เห็นข้อมูลบริษัท"));
  assert.ok(BACKUP_SYSTEM_PROMPT.includes("ปุ่มลัด"));
});

check("the instructions forbid inventing menu or button names, because the backup cannot see the screen", () => {
  assert.ok(BACKUP_SYSTEM_PROMPT.includes("ห้ามระบุชื่อเมนู"));
});

check("chat fallback tries a local quick command before the external backup", () => {
  const chat = readFileSync(new URL("../src/app/api/ai/chat/route.ts", import.meta.url), "utf8");
  assert.match(chat, /async function localQuickReply/);
  assert.match(chat, /parseQuickCommand/);
  const fallbackBlock = chat.slice(chat.indexOf('engine.decision.mode === "fallback"'));
  assert.ok(
    fallbackBlock.indexOf("localQuickReply") >= 0 &&
      fallbackBlock.indexOf("localQuickReply") < fallbackBlock.indexOf("backupAnswer"),
    "fallback mode must try local quick before backup",
  );
  const chatView = readFileSync(new URL("../src/features/ai/ai-chat-view.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(chatView, /if \(fallback && !hasFiles\)/);
  assert.match(chatView, /if \(!hasFiles\) [\s\S]*parseQuickCommand/);
  assert.match(chatView, /ส่งออก Excel/);
  assert.doesNotMatch(chatView, /ดาวน์โหลดสรุปเป็น Excel/);
  const workspace = readFileSync(new URL("../src/features/ai/ai-workspace.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(workspace, /if \(fallback && !hasFiles\)/);
  assert.match(workspace, /ส่งออก Excel/);
  assert.doesNotMatch(workspace, /ดาวน์โหลด Excel/);
  const banner = readFileSync(new URL("../src/features/ai/fallback-ui.tsx", import.meta.url), "utf8");
  assert.match(banner, /คำสั่งสั้นที่ตรงปุ่มลัด/);
  assert.doesNotMatch(banner, /ถ้าพิมพ์คำถามเอง คำถามที่พิมพ์จะถูกส่งไปให้ผู้ให้บริการ AI สำรองภายนอกตอบ/);
});

console.log(`\n${n} checks passed`);
