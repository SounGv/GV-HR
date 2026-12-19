/**
 * Pure text builders of the "send the summary" panel of the detailed evaluation report (docs/mockups/appraisal-report-v2.html) and
 * of the "prepare the talk" note (docs/mockups/appraisal-report-v3.html). Display only: every figure is one already on the page,
 * nothing is recalculated. No imports, so `node --experimental-strip-types scripts/check-detail-report-share.mjs` can run it.
 */

export interface ShareRow {
  label: string;
  value: number;
  /** Change from the period before, in points; null when there is nothing to compare. */
  delta: number | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const num = (n: number) => (Number.isInteger(r1(n)) ? String(r1(n)) : r1(n).toFixed(1));

/** "▲ 3 จุด", "▼ 5 จุด" or "● เท่าเดิม": the direction is a symbol and a word, never colour. Empty when there is no change figure. */
export function changeWords(delta: number | null): string {
  if (delta === null) return "";
  const size = r1(Math.abs(delta)); // rounded on the size, so +5.25 and -5.25 read alike
  if (size === 0) return "● เท่าเดิม";
  return `${delta > 0 ? "▲" : "▼"} ${num(size)} จุด`;
}

const value = (n: number, showPercent: boolean) => `${num(n)}${showPercent ? "%" : ""}`;

export interface SummaryInput {
  /** e.g. "สรุปประเมิน ธ.ค. 69 · ทั้งบริษัท". */
  title: string;
  avg: number | null;
  avgDelta: number | null;
  /** Answer sheets submitted out of asked, left out when null. */
  progress: { submitted: number; total: number } | null;
  rows: ShareRow[];
  showPercent: boolean;
  showDelta: boolean;
}

/** The message that goes to the clipboard or the LINE chat. */
export function summaryText(i: SummaryInput): string {
  const lines = [i.title];
  const head: string[] = [];
  if (i.avg !== null) head.push(`เฉลี่ย ${value(i.avg, i.showPercent)}${i.showDelta && i.avgDelta !== null ? ` (${changeWords(i.avgDelta)})` : ""}`);
  if (i.progress && i.progress.total > 0) head.push(`ส่งแล้ว ${i.progress.submitted}/${i.progress.total}`);
  if (head.length) lines.push(head.join(" · "));
  for (const r of i.rows) lines.push(`• ${r.label} ${value(r.value, i.showPercent)}${i.showDelta && r.delta !== null ? ` (${changeWords(r.delta)})` : ""}`);
  return lines.join("\n");
}

/** LINE's share link takes text only (it cannot attach a picture), and very long text is cut so the link still opens. */
export const LINE_TEXT_LIMIT = 900;
export function lineShareUrl(text: string): string {
  const t = text.length > LINE_TEXT_LIMIT ? `${text.slice(0, LINE_TEXT_LIMIT - 1)}…` : text;
  return `https://line.me/R/msg/text/?${encodeURIComponent(t)}`;
}

export interface TalkInput {
  name: string;
  score: number;
  prev: number | null;
  raters: number;
  /** Plain-words reasons from the flags, e.g. "ตกติดต่อกัน 3 เดือน รวมลง 10 จุด". */
  reasons: string[];
}

/** A short note to open a one-to-one talk with: the facts first, then an open question. It never says what the person should do. */
export function talkText(i: TalkInput): string {
  const lines = [`เตรียมคุย 1:1 กับ ${i.name}`, `คะแนน ${num(i.score)}% จากผู้ประเมิน ${i.raters} คน${i.prev !== null ? ` · รอบก่อน ${num(i.prev)}%` : ""}`];
  if (i.reasons.length) for (const r of i.reasons) lines.push(`• ${r}`);
  else lines.push("• ไม่มีเรื่องที่เข้าเกณฑ์ให้ต้องกังวล");
  lines.push("คำถามเปิด: ช่วงนี้งานหรือสถานการณ์อะไรเปลี่ยนไปบ้าง และอยากให้ช่วยอะไร");
  return lines.join("\n");
}
