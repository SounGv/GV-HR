import { createHash } from "crypto";

/**
 * Rules for "the system has a problem" alerts, kept free of the database and of "@/" imports so
 * scripts/check-system-alert.mjs can test them in plain Node.
 *
 * LINE's free plan allows a few hundred messages a month, and one broken page can throw the same
 * error hundreds of times an hour. So the same problem is sent at most once an hour, and the whole
 * month at most MONTHLY_LINE_CAP times; past that the alert still lands in the admins' in-app bell.
 */

export const REPEAT_WINDOW_MS = 60 * 60 * 1000;
export const MONTHLY_LINE_CAP = 30;

export type AlertInput = {
  /** Where it broke: an API path, a page path, or a job name such as "cron:attendance-check". */
  source: string;
  /** The error text. Trimmed and masked before it is stored or sent. */
  message: string;
  /** Next.js error digest, when there is one: matches the line in the Vercel logs. */
  digest?: string | null;
  /** "server" (API, page render, job) or "browser" (a screen that crashed on the person's phone or computer). */
  side?: "server" | "browser";
};

/**
 * Takes out what should not travel in a chat message (e-mail addresses, long numbers such as ids or
 * phone numbers, tokens in URLs) and cuts the text short. Error texts can carry what a person typed.
 */
export function maskMessage(message: string, max = 180): string {
  const oneLine = (message || "ไม่มีข้อความ").replace(/\s+/g, " ").trim();
  const masked = oneLine
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[อีเมล]")
    .replace(/([?&][\w-]*(token|key|secret|code|password)[\w-]*=)[^&\s]+/gi, "$1[ซ่อน]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]")
    .replace(/\d{6,}/g, "[ตัวเลข]");
  return masked.length > max ? `${masked.slice(0, max - 1)}…` : masked;
}

/** Drops ids and numbers from a path so /api/employees/123/x and /api/employees/456/x are the same problem. */
export function normaliseSource(source: string): string {
  return (source || "ไม่ทราบที่มา")
    .split("?")[0]
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, ":id")
    .replace(/\/\d+(?=\/|$)/g, "/:n");
}

/**
 * The API path an error came from, read off its stack ("…/.next/server/app/api/leave/[id]/route.js" →
 * "/api/leave/[id]"). The shared API error handler does not get the request, so the stack is the only clue.
 */
export function sourceFromStack(stack: string | undefined, fallback = "API"): string {
  const m = (stack ?? "").replace(/\\/g, "/").match(/app\/api\/(.+?)\/route\.[jt]sx?/);
  return m ? `/api/${m[1]}` : fallback;
}

/** One key per kind of problem: the same place failing with the same message. */
export function alertKey(input: AlertInput): string {
  const text = `${input.side ?? "server"}|${normaliseSource(input.source)}|${maskMessage(input.message, 120)}`;
  return createHash("sha256").update(text).digest("hex").slice(0, 24);
}

/** Start of the current calendar month in Bangkok (UTC+7), as a Date. */
export function bangkokMonthStart(now: Date): Date {
  const bkk = new Date(now.getTime() + 7 * 3600_000);
  return new Date(Date.UTC(bkk.getUTCFullYear(), bkk.getUTCMonth(), 1) - 7 * 3600_000);
}

/**
 * What to do with one occurrence.
 * - "skip": the same problem was already reported less than an hour ago.
 * - "line": send it on LINE (and keep a record).
 * - "app-only": the month's LINE allowance for alerts is spent, so only the in-app bell gets it.
 */
export function decide(opts: { lastReportedAt: Date | null; lineSentThisMonth: number; now: Date }): "skip" | "line" | "app-only" {
  if (opts.lastReportedAt && opts.now.getTime() - opts.lastReportedAt.getTime() < REPEAT_WINDOW_MS) return "skip";
  if (opts.lineSentThisMonth >= MONTHLY_LINE_CAP) return "app-only";
  return "line";
}

const SIDE_WORD = { server: "ระบบหลังบ้าน", browser: "หน้าจอผู้ใช้" } as const;

/** The LINE / bell text. Short, Thai, and says where to look next. */
export function formatAlert(input: AlertInput, now: Date): { title: string; body: string; text: string } {
  const time = now.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" });
  const title = "GV One มีปัญหา";
  const lines = [
    `ที่: ${normaliseSource(input.source)} (${SIDE_WORD[input.side ?? "server"]})`,
    `ข้อความ: ${maskMessage(input.message)}`,
    `เวลา: ${time}`,
    ...(input.digest ? [`รหัสค้นใน log: ${input.digest}`] : []),
    "เรื่องเดียวกันจะไม่แจ้งซ้ำภายใน 1 ชั่วโมง ดูรายละเอียดใน log ของเว็บ",
  ];
  const body = lines.join("\n");
  return { title, body, text: `⚠️ ${title}\n${body}` };
}
