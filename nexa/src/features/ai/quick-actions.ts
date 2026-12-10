/**
 * The quick actions of น้องวีบอท: questions and commands answered from our own data with no AI, so they are free,
 * instant and never leave the system. This file has the list, the short-command reader and the plain-text form of
 * an answer. The work itself is src/lib/ai/quick.ts. No imports, so scripts/check-ai-quick.mjs can test it directly.
 */

export type QuickAction =
  | "late_today"
  | "absent_today"
  | "pending_approvals"
  | "leave_quota"
  | "scan_month"
  | "scan_daily"
  | "shifts_week"
  | "eval_progress"
  | "leave_ranking"
  | "headcount"
  | "announce"
  | "notify";

/** `prefix`: for a button that needs a name, the words put in the box so the person only types the name. */
export const QUICK_ACTIONS: { id: QuickAction; label: string; icon: "clock" | "users" | "clip" | "cal" | "chart" | "mega" | "bell"; needs: "none" | "name" | "form"; prefix?: string }[] = [
  { id: "late_today", label: "ใครมาสายวันนี้", icon: "clock", needs: "none" },
  { id: "absent_today", label: "ใครขาดวันนี้", icon: "users", needs: "none" },
  { id: "pending_approvals", label: "มีอะไรรออนุมัติ", icon: "clip", needs: "none" },
  { id: "leave_quota", label: "วันลาคงเหลือของ…", icon: "cal", needs: "name", prefix: "วันลาคงเหลือของ " },
  { id: "scan_month", label: "เวลาเข้า-ออกเดือนนี้ของ…", icon: "clock", needs: "name", prefix: "เวลาเข้าออกของ " },
  { id: "scan_daily", label: "เวลาเข้า-ออกพนักงานรายวัน", icon: "clock", needs: "none" },
  { id: "shifts_week", label: "ตารางกะสัปดาห์นี้", icon: "cal", needs: "none" },
  { id: "eval_progress", label: "ความคืบหน้ารอบประเมิน", icon: "chart", needs: "none" },
  { id: "leave_ranking", label: "ใครลาเยอะสุดปีนี้", icon: "cal", needs: "none" },
  { id: "headcount", label: "จำนวนพนักงานแยกแผนก", icon: "users", needs: "none" },
  { id: "announce", label: "ส่งประกาศ", icon: "mega", needs: "form" },
  { id: "notify", label: "ส่งแจ้งเตือน", icon: "bell", needs: "form" },
];

export interface QuickCommand {
  action: QuickAction;
  /** The person named in "โควตา สมชาย". */
  name?: string;
  /** What followed "ประกาศ" or "แจ้งเตือน", offered as the title of the form. */
  title?: string;
  /** The "5" in "ลาเยอะสุด 5 อันดับ". */
  count?: number;
  /** The month asked for ("เดือน 11", "เดือนพฤศจิกายน"), 1 to 12; absent means this month. */
  month?: number;
  /** An exact range typed as "1/11/2569 - 27/11/2569", as ISO days (Gregorian year); wins over `month`. */
  from?: string;
  to?: string;
}

/** What the chat sends to /api/ai/quick for a command read from typed text. */
export function quickRequestOf(cmd: QuickCommand): { action: QuickAction; name?: string; count?: number; month?: number; from?: string; to?: string } {
  return {
    action: cmd.action,
    ...(cmd.name ? { name: cmd.name } : {}),
    ...(cmd.count ? { count: cmd.count } : {}),
    ...(cmd.month ? { month: cmd.month } : {}),
    ...(cmd.from && cmd.to ? { from: cmd.from, to: cmd.to } : {}),
  };
}

export const THAI_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

/** "เดือน 11" or a month name inside a sentence; undefined when none is said. */
function monthIn(t: string): number | undefined {
  const d = /เดือน\s*(\d{1,2})(?!\d)/.exec(t);
  if (d) {
    const n = Number(d[1]);
    if (n >= 1 && n <= 12) return n;
  }
  const i = THAI_MONTHS.findIndex((m) => t.includes(m));
  return i >= 0 ? i + 1 : undefined;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** A real calendar day as ISO text, or null ("31/2/2026" is not a day). Years above 2400 are Buddhist. */
function isoDay(y: number, m: number, d: number): string | null {
  const year = y > 2400 ? y - 543 : y;
  const t = new Date(Date.UTC(year, m - 1, d));
  if (t.getUTCFullYear() !== year || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return t.toISOString().slice(0, 10);
}

/**
 * An exact range typed as "1/11/2569 - 27/11/2569" or "1-27/11/2569". Returns the range and the text without it;
 * no range when the days are not real, run backwards, or span more than a year (the words are then left in place).
 */
function rangeIn(t: string): { from?: string; to?: string; rest: string } {
  const sep = "\\s*(?:-|–|ถึงวันที่|จนถึง|ถึง)\\s*";
  const full = new RegExp(`(\\d{1,2})\\s*/\\s*(\\d{1,2})\\s*/\\s*(\\d{4})${sep}(\\d{1,2})\\s*/\\s*(\\d{1,2})\\s*/\\s*(\\d{4})`).exec(t);
  const short = full ? null : new RegExp(`(\\d{1,2})${sep}(\\d{1,2})\\s*/\\s*(\\d{1,2})\\s*/\\s*(\\d{4})`).exec(t);
  let from: string | null = null;
  let to: string | null = null;
  const hit = full ?? short;
  if (full) {
    from = isoDay(Number(full[3]), Number(full[2]), Number(full[1]));
    to = isoDay(Number(full[6]), Number(full[5]), Number(full[4]));
  } else if (short) {
    from = isoDay(Number(short[4]), Number(short[3]), Number(short[1]));
    to = isoDay(Number(short[4]), Number(short[3]), Number(short[2]));
  }
  if (!hit || !from || !to || from > to || Date.parse(to) - Date.parse(from) > 365 * 86400000) return { rest: t };
  return { from, to, rest: t.replace(hit[0], " ") };
}

/** Polite and filler words that do not change what is asked. Longest first, so "มีอะไร" goes before "มี". */
const FILLERS = ["ถึงไหนแล้ว", "ถึงไหน", "แล้ว", "สัปดาห์นี้", "ทั้งหมด", "ตอนนี้", "วันนี้", "หรือเปล่า", "มีอะไร", "ขอดู", "กี่คน", "บ้าง", "ไหม", "เปล่า", "ครับ", "ค่ะ", "คะ", "นะ", "หน่อย", "เช็กดู", "เช็คดู", "เช็ก", "เช็ค", "ดู", "ใคร", "มี", "คำขอ", "รายการ", "การ", "ที่"];

/** Exactly what is left once the filler words are gone. Anything else (a name, another topic) is not understood. */
const CORES: Record<string, QuickAction> = {
  มาสาย: "late_today",
  สาย: "late_today",
  ขาด: "absent_today",
  ขาดงาน: "absent_today",
  ไม่มา: "absent_today",
  ไม่มาทำงาน: "absent_today",
  รออนุมัติ: "pending_approvals",
  รอฉันอนุมัติ: "pending_approvals",
  ต้องอนุมัติ: "pending_approvals",
  อนุมัติ: "pending_approvals",
  ตารางกะ: "shifts_week",
  กะ: "shifts_week",
  กะงาน: "shifts_week",
  ความคืบหน้ารอบประเมิน: "eval_progress",
  ความคืบหน้าประเมิน: "eval_progress",
  รอบประเมิน: "eval_progress",
  ประเมิน: "eval_progress",
  พนักงานแยกแผนก: "headcount",
  พนักงานแยกตามแผนก: "headcount",
  พนักงานตามแผนก: "headcount",
  จำนวนพนักงาน: "headcount",
  จำนวนพนักงานแยกแผนก: "headcount",
  จำนวนพนักงานแยกตามแผนก: "headcount",
  จำนวนพนักงานตามแผนก: "headcount",
};

/**
 * Reads a short typed command. Only the phrasings below are understood: anything else returns null, never a guess,
 * so the fallback says it does not understand instead of answering the wrong question. A sentence that merely
 * contains a keyword ("ใบลาของสมชายที่รออนุมัติ") is not a command.
 */
export function parseQuickCommand(raw: string): QuickCommand | null {
  const t = clean(raw);
  if (!t || t.length > 120) return null;

  // The button types "วันลาคงเหลือของ "; the old words ("โควตา", "เช็คโควตา") still work for people who type them.
  const quota = /^(?:(?:เช็ค|เช็ก|ดู)\s*)?(?:โควตา(?:วันลา)?|วันลาคงเหลือ|วันลาเหลือ|สิทธิ์ลา)\s*(?:ของ\s*)?(.*)$/.exec(t);
  if (quota) {
    const name = clean(quota[1] ?? "");
    return name ? { action: "leave_quota", name } : { action: "leave_quota" };
  }
  // "เวลาเข้าออกของสมชาย" (the button), "ลงเวลาเข้าออกของสมชาย", the old "สแกนเข้าออกของสมชาย", also
  // "ดึงรายงาน พนักงานสแกนเข้าออกงาน รายวันของเดือน11 ให้หน่อย" (no name left: the answer links to the report).
  const scan = /^(?:ดึง|ขอ|ดู|เช็ก|เช็ค)?\s*(?:รายงาน)?\s*(?:พนักงาน)?\s*(?:สแกน|(?:การ)?(?:ลง)?เวลา)เข้า\s*[-/]?\s*ออก(?:งาน)?(.*)$/.exec(t);
  if (scan) {
    const asked = scan[1] ?? "";
    const { from, to, rest } = rangeIn(asked);
    const month = from ? undefined : monthIn(rest);
    // "พนักงานรายวัน" is the staff paid by the day; a bare "รายวัน" means the day-by-day report.
    const dailyStaff = /พนักงานรายวัน|รายวัน(?:ทุกคน|ทั้งหมด)/.test(asked);
    let left = rest.replace(/เดือน\s*\d{1,2}(?!\d)/g, " ");
    for (const m of THAI_MONTHS) left = left.split(m).join(" ");
    const name = clean(left.replace(/เดือน(?:นี้)?|รายวัน|พนักงาน|วันที่|ตั้งแต่|ให้หน่อย|หน่อย|ครับ|ค่ะ|คะ/g, " ").replace(/^\s*(?:ของ\s*)+/, ""));
    const range = from && to ? { from, to } : {};
    if (dailyStaff && !name) return { action: "scan_daily", ...range, ...(month ? { month } : {}) };
    return { action: "scan_month", ...(name ? { name } : {}), ...(month ? { month } : {}), ...range };
  }
  const ranking = /^(?:ปีนี้\s*)?(?:ใคร)?ลา(?:เยอะ|มาก|บ่อย)สุด(?:ปีนี้)?\s*(?:(\d{1,2})\s*อันดับ(?:แรก)?)?\s*(?:แยก(?:ตาม)?ประเภท(?:ลา)?)?$/.exec(t);
  if (ranking) return ranking[1] ? { action: "leave_ranking", count: Number(ranking[1]) } : { action: "leave_ranking" };
  const announce = /^(?:ส่ง|สร้าง|ลง)?ประกาศ(?:\s+(.*))?$/.exec(t);
  if (announce) return announce[1] ? { action: "announce", title: clean(announce[1]) } : { action: "announce" };
  const notify = /^(?:ส่ง)?แจ้งเตือน(?:ทุกคน)?(?:\s+(.*))?$/.exec(t);
  if (notify) return notify[1] ? { action: "notify", title: clean(notify[1]) } : { action: "notify" };

  let core = t.replace(/\s+/g, "");
  for (const f of FILLERS) core = core.split(f).join("");
  const action = CORES[core];
  return action ? { action } : null;
}

/** What a quick action returns, ready to show as an answer. */
export interface QuickResultBody {
  text: string;
  table?: { head: string[]; rows: string[][] };
  /** Shown after the table, e.g. "แสดง 20 จาก 34 คน". */
  note?: string;
}

/** A line under every local answer, so people can see it did not use the AI. */
export const LOCAL_SOURCE_LINE = "ตอบจากข้อมูลในระบบ ไม่ใช้ AI ไม่มีข้อมูลออกนอกระบบ";

const cell = (s: string) => s.replace(/\|/g, "/").replace(/\r?\n/g, " ");

/** A Markdown table; a pipe or line break inside a cell cannot break it. */
export function tableToMarkdown(head: string[], rows: string[][]): string {
  return [`| ${head.map(cell).join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`)].join("\n");
}

/** The answer as Markdown, the form the chat already shows (headings, tables). */
export function quickToMarkdown(r: QuickResultBody): string {
  const parts = [r.text];
  if (r.table && r.table.rows.length > 0) parts.push(tableToMarkdown(r.table.head, r.table.rows));
  if (r.note) parts.push(r.note);
  parts.push(`*${LOCAL_SOURCE_LINE}*`);
  return parts.join("\n\n");
}

/** At most this many rows on screen; the real total is said in the note. */
export const QUICK_MAX_ROWS = 20;

export function rowsNote(shown: number, total: number, unit: string): string | undefined {
  return total > shown ? `แสดง ${shown} จาก ${total} ${unit}` : undefined;
}
