// Checks the "GV One มีปัญหา" alert rules and the LINE client of the alert account, against a fake LINE server on localhost.
// No database, no real LINE. Run: node --experimental-strip-types scripts/check-system-alert.mjs
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import {
  alertKey, bangkokMonthStart, decide, formatAlert, maskMessage, MONTHLY_LINE_CAP, normaliseSource, REPEAT_WINDOW_MS, sourceFromStack,
} from "../src/lib/system-alert/policy.ts";
import { alertRecipients, alertSetupReply, isAlertLineReady, pushAlert, replyAlert, verifyAlertSignature } from "../src/lib/integrations/line-alert.ts";

const root = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");

let n = 0;
const check = async (name, fn) => {
  await fn();
  n++;
  console.log(`ok  ${name}`);
};

await check("e-mails, long numbers, ids and secrets in URLs are masked, and the text is cut short", () => {
  const m = maskMessage("User a.b+c@gadgetvilla.co.th failed id 0812345678 for 3f2b1c4d-1111-2222-3333-444455556666 at /x?token=abc123&page=2");
  assert.ok(!m.includes("@gadgetvilla"), m);
  assert.ok(!m.includes("0812345678"), m);
  assert.ok(!m.includes("3f2b1c4d-1111"), m);
  assert.ok(!m.includes("abc123"), m);
  assert.ok(m.includes("page=2"), "ordinary query values stay");
  assert.equal(maskMessage("x".repeat(500)).length, 180);
  assert.equal(maskMessage(""), "ไม่มีข้อความ");
});

await check("the same place with different ids is one problem; another place or message is another", () => {
  const a = alertKey({ source: "/api/employees/3f2b1c4d-1111-2222-3333-444455556666/history", message: "TypeError: x is undefined" });
  const b = alertKey({ source: "/api/employees/9a9a9a9a-1111-2222-3333-444455556666/history?tab=1", message: "TypeError: x is undefined" });
  assert.equal(a, b);
  assert.notEqual(a, alertKey({ source: "/api/leave", message: "TypeError: x is undefined" }));
  assert.notEqual(a, alertKey({ source: "/api/employees/1/history", message: "RangeError: bad" }));
  assert.notEqual(a, alertKey({ source: "/api/employees/1/history", message: "TypeError: x is undefined", side: "browser" }));
  assert.equal(normaliseSource("/attendance/42/edit?x=1"), "/attendance/:n/edit");
});

await check("the API path is read off a production or Windows stack", () => {
  assert.equal(sourceFromStack("Error: boom\n    at GET (/var/task/.next/server/app/api/leave/[id]/route.js:1:2)"), "/api/leave/[id]");
  assert.equal(sourceFromStack("Error\n at x (E:\\HR_GV\\nexa\\src\\app\\api\\cron\\attendance-check\\route.ts:5:1)"), "/api/cron/attendance-check");
  assert.equal(sourceFromStack(undefined), "API");
});

await check("a repeat within an hour is skipped; the monthly cap moves alerts to the bell only", () => {
  const now = new Date("2026-12-04T10:00:00Z");
  assert.equal(decide({ lastReportedAt: null, lineSentThisMonth: 0, now }), "line");
  assert.equal(decide({ lastReportedAt: new Date(now.getTime() - REPEAT_WINDOW_MS + 60_000), lineSentThisMonth: 0, now }), "skip");
  assert.equal(decide({ lastReportedAt: new Date(now.getTime() - REPEAT_WINDOW_MS - 1), lineSentThisMonth: 0, now }), "line");
  assert.equal(decide({ lastReportedAt: null, lineSentThisMonth: MONTHLY_LINE_CAP - 1, now }), "line");
  assert.equal(decide({ lastReportedAt: null, lineSentThisMonth: MONTHLY_LINE_CAP, now }), "app-only");
});

await check("the month starts at midnight Bangkok time", () => {
  assert.equal(bangkokMonthStart(new Date("2026-11-30T18:00:00Z")).toISOString(), "2026-11-30T17:00:00.000Z", "01:00 on 1 Dec in Bangkok is already December");
  assert.equal(bangkokMonthStart(new Date("2026-11-30T16:00:00Z")).toISOString(), "2026-10-31T17:00:00.000Z", "23:00 on 30 Nov is still November");
});

await check("the message says where, what, when and the log id, in Thai, with no e-mail in it", () => {
  const f = formatAlert({ source: "/api/leave/7", message: "PrismaClientKnownRequestError: a@b.co timeout", digest: "12345" }, new Date("2026-12-04T03:05:00Z"));
  assert.ok(f.text.startsWith("⚠️ GV One มีปัญหา"));
  assert.ok(f.body.includes("ที่: /api/leave/:n (ระบบหลังบ้าน)"));
  assert.ok(f.body.includes("รหัสค้นใน log: 12345"));
  assert.ok(f.body.includes("10:05"), "Bangkok time");
  assert.ok(!f.text.includes("a@b.co"));
  assert.ok(formatAlert({ source: "/leave", message: "x", side: "browser" }, new Date()).body.includes("หน้าจอผู้ใช้"));
});

// Fake LINE: records calls and answers what the test asks for.
const calls = [];
let answer = { status: 200, body: "{}" };
const server = createServer((req, res) => {
  let data = "";
  req.on("data", (c) => (data += c));
  req.on("end", () => {
    calls.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(data || "{}") });
    res.writeHead(answer.status, { "Content-Type": "application/json" });
    res.end(answer.body);
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
process.env.LINE_ALERT_API_BASE = `http://127.0.0.1:${server.address().port}`;

try {
  await check("nothing is sent without a token or without recipients", async () => {
    delete process.env.LINE_ALERT_CHANNEL_ACCESS_TOKEN;
    delete process.env.LINE_CHANNEL_ACCESS_TOKEN;
    process.env.LINE_ALERT_TO = "Uaaa";
    assert.equal(isAlertLineReady(), false);
    assert.equal(await pushAlert("x"), "off");
    process.env.LINE_ALERT_CHANNEL_ACCESS_TOKEN = "test-token";
    process.env.LINE_ALERT_TO = " , ";
    assert.deepEqual(alertRecipients(), []);
    assert.equal(await pushAlert("x"), "off");
    assert.equal(calls.length, 0);
  });

  await check("one push per recipient, with the alert account's token", async () => {
    process.env.LINE_ALERT_TO = "Uaaa, Cgroup1";
    answer = { status: 200, body: "{}" };
    assert.equal(isAlertLineReady(), true);
    assert.equal(await pushAlert("⚠️ GV One มีปัญหา"), "sent");
    assert.deepEqual(calls.map((c) => [c.path, c.body.to]), [["/v2/bot/message/push", "Uaaa"], ["/v2/bot/message/push", "Cgroup1"]]);
    assert.equal(calls[0].auth, "Bearer test-token");
    assert.equal(calls[0].body.messages[0].text, "⚠️ GV One มีปัญหา");
  });

  await check("LINE's monthly limit answer is told apart from other failures", async () => {
    process.env.LINE_ALERT_TO = "Uaaa";
    answer = { status: 429, body: '{"message":"You have reached your monthly limit."}' };
    assert.equal(await pushAlert("x"), "quota");
    answer = { status: 500, body: "{}" };
    assert.equal(await pushAlert("x"), "failed");
    answer = { status: 200, body: "{}" };
    assert.equal(await replyAlert("rt-1", "hi"), "sent");
    assert.equal(calls.at(-1).path, "/v2/bot/message/reply");
  });

  await check("a webhook call is accepted only with LINE's signature made from the alert secret", () => {
    process.env.LINE_ALERT_CHANNEL_SECRET = "s3cret";
    delete process.env.LINE_CHANNEL_SECRET;
    const raw = '{"events":[]}';
    const good = createHmac("sha256", "s3cret").update(raw).digest("base64");
    assert.equal(verifyAlertSignature(raw, good), true);
    assert.equal(verifyAlertSignature(raw + " ", good), false);
    assert.equal(verifyAlertSignature(raw, null), false);
    delete process.env.LINE_ALERT_CHANNEL_SECRET;
    assert.equal(verifyAlertSignature(raw, good), false);
  });

  await check("staff LINE token is not used for alerts, and LINE_PAUSED does not stop alerts", async () => {
    delete process.env.LINE_ALERT_CHANNEL_ACCESS_TOKEN;
    process.env.LINE_CHANNEL_ACCESS_TOKEN = "staff-token";
    process.env.LINE_PAUSED = "true";
    process.env.LINE_ALERT_TO = "Cgroup1";
    const before = calls.length;
    assert.equal(isAlertLineReady(), false);
    assert.equal(await pushAlert("outage"), "off");
    assert.equal(calls.length, before);
    process.env.LINE_ALERT_CHANNEL_ACCESS_TOKEN = "alert-token";
    process.env.LINE_ALERT_CHANNEL_SECRET = "alert-secret";
    process.env.LINE_CHANNEL_SECRET = "staff-secret";
    answer = { status: 200, body: "{}" };
    assert.equal(isAlertLineReady(), true);
    assert.equal(await pushAlert("outage"), "sent");
    assert.equal(calls.at(-1).auth, "Bearer alert-token");
    const raw = '{"events":[]}';
    const staffSig = createHmac("sha256", "staff-secret").update(raw).digest("base64");
    const alertSig = createHmac("sha256", "alert-secret").update(raw).digest("base64");
    assert.equal(verifyAlertSignature(raw, staffSig), false);
    assert.equal(verifyAlertSignature(raw, alertSig), true);
    delete process.env.LINE_PAUSED;
    delete process.env.LINE_CHANNEL_ACCESS_TOKEN;
    delete process.env.LINE_CHANNEL_SECRET;
    delete process.env.LINE_ALERT_CHANNEL_SECRET;
    process.env.LINE_ALERT_CHANNEL_ACCESS_TOKEN = "test-token";
  });

  await check("shared mode still answers รหัส in a group, but the staff Attendance webhook does not use it", () => {
    const group = { type: "message", replyToken: "r1", source: { type: "group", groupId: "Cabc" }, message: { type: "text", text: "รหัส" } };
    const reply = alertSetupReply(group, "shared");
    assert.ok(reply && reply.includes("Cabc"), reply);
    assert.equal(alertSetupReply({ ...group, message: { type: "text", text: "hello" } }, "shared"), null);
    const staffWebhook = readFileSync(join(root, "src/app/api/integrations/line/webhook/route.ts"), "utf8");
    assert.equal(staffWebhook.includes("alertSetupReply"), false, "staff webhook must not answer รหัส/ทดสอบ with the alert bot");
    assert.equal(staffWebhook.includes("replyAlert"), false, "staff webhook must not call replyAlert");
  });

  await check("outage alerts prefer the in-app bell unless SYSTEM_ALERT_LINE is on", () => {
    const src = readFileSync(join(root, "src/lib/system-alert/index.ts"), "utf8");
    assert.match(src, /SYSTEM_ALERT_LINE === "true"/, "LINE outage pushes must stay opt-in");
    assert.match(src, /notifyPermissionHolders/, "admins must get the in-app bell");
  });
} finally {
  server.close();
}

console.log(`\n${n} checks passed`);
