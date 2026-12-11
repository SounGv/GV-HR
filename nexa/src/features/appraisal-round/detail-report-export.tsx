"use client";

import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, ImageDown, Printer } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { failText } from "@/lib/fail-text";
import { cn } from "@/lib/utils";

import { Segmented } from "./detail-report-svg";
import { buildExportTable, chartPages, chartRows, exportFileName, monthRangeText, pageRows, percentText, pickMonths, type ExportFormat, type ExportInput, type ExportNameMode, type ExportSort, type ExportTable } from "./detail-report-export-rules";
import { exportChartPng } from "./detail-report-export-chart";
import { bandOfScore, changeText, EXPORT_CELL, EXPORT_WORD, exportPng, hasLow, LOW_NOTE, PEOPLE_PER_PICTURE, showNum } from "./detail-report-export-image";
import type { DetailOverview } from "./detail-report-types";
import { MIN_TEAM_SIZE } from "./exec-summary-rules";

const madeOn = () => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date());

function inputOf(data: DetailOverview): ExportInput {
  const h = data.history;
  const blank = h.rounds.map(() => null);
  const countOf = new Map(data.teams.map((t) => [t.department, t.count]));
  const byEmployee = new Map(h.people.map((p) => [p.employeeId, p.values]));
  const at = h.rounds.findIndex((r) => r.id === data.roundId);
  return {
    labels: h.rounds.map((r) => r.label),
    company: h.company,
    companyCount: data.people.length,
    teams: h.teams.map((t) => ({ department: t.department, count: countOf.get(t.department) ?? 0, values: t.values })),
    people: [
      ...data.people.map((p) => ({ name: p.name, nickname: p.nickname, code: p.code, department: p.department, values: byEmployee.get(p.employeeId) ?? blank, raters: p.raters })),
      // People scored in earlier months but not in this round: listed only when they have a score in a month picked.
      ...(h.others ?? []).map((p) => ({ name: p.name, nickname: p.nickname, code: p.code, department: p.department, values: p.values, optional: true })),
    ],
    ratersMonth: at >= 0 ? at : null,
  };
}

/** A score cell's text: a percent like HR's sheet for the person format, the plain number for the team format. */
const cellText = (t: ExportTable, v: number | null) => (t.format === "person" ? percentText(v) : showNum(v));

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Some browsers start the download after the click returns; revoking at once can cancel it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** A plain page with only the table, in its own window, so printing (or saving as PDF) never carries the menus of the site. */
function printHtml(t: ExportTable, date: string): string {
  const hasRank = t.rows.some((r) => r.rank !== null);
  const team = t.format === "team";
  const head = `<tr>${hasRank ? "<th>ที่</th>" : ""}<th class="l">${esc(t.nameHead)}</th>${t.showRaters ? "<th>จำนวนผู้ประเมิน</th>" : ""}${t.monthLabels.map((l) => `<th>${esc(l)}</th>`).join("")}${t.showAverage ? "<th>เฉลี่ย</th>" : ""}${t.showChange ? "<th>ขึ้นลง</th>" : ""}<th>สถานะ</th></tr>`;
  const rows = t.rows
    .map(
      (r) =>
        `<tr class="${r.total ? "tot" : ""}">${hasRank ? `<td class="rk">${r.rank ?? ""}</td>` : ""}<td class="nm"><b>${esc(r.name)}</b>${team ? `<small>${esc(r.sub)}</small>` : ""}</td>${t.showRaters ? `<td>${r.raters ?? "-"}</td>` : ""}${r.values
          .map((v) => `<td class="c" style="${v === null ? "" : `background:${EXPORT_CELL[bandOfScore(v)]}`}">${cellText(t, v)}${v !== null && v < 80 ? " !" : ""}</td>`)
          .join("")}${t.showAverage ? `<td>${cellText(t, r.average)}</td>` : ""}${t.showChange ? `<td class="d">${esc(changeText(r.change))}</td>` : ""}<td class="s">${r.total ? "" : r.band ? esc(EXPORT_WORD[r.band]) : "-"}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(t.title)}</title><style>
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{margin:24px auto;max-width:980px;padding:0 16px;font-family:"Leelawadee UI","Noto Sans Thai",Roboto,sans-serif;color:#212529;line-height:1.6}
  .brand{display:inline-block;background:#0d47a1;color:#fff;font-weight:700;border-radius:6px;padding:0 12px;line-height:28px}
  h1{margin:8px 0 2px;font-size:24px;line-height:1.4}.sub{color:#4b5866;margin:0 0 16px;border-bottom:3px solid #0d47a1;padding-bottom:12px;font-size:15px}
  table{border-collapse:collapse;font-size:15px;min-width:560px}thead{display:table-header-group}
  th{background:#1976d2;color:#fff;font-size:14px;font-weight:700;padding:8px 14px;white-space:nowrap}th.l{text-align:left;min-width:190px}
  td{border-bottom:1px solid #e3e7ec;height:36px;padding:0 14px;text-align:center;font-variant-numeric:tabular-nums;white-space:nowrap}
  td.nm{text-align:left;white-space:normal;font-size:15px}td.nm small{display:block;color:#5f6b7a;font-size:12px;line-height:1.3}
  td.c{font-weight:700;min-width:96px;border-left:2px solid #fff;border-right:2px solid #fff}td.rk{color:#5f6b7a;width:36px;padding:0 8px}td.s{font-weight:600;min-width:104px}td.d{font-size:13px}
  table.team td{height:50px}tr.tot td{border-top:2px solid #212529;border-bottom:0;font-weight:700;background:#f4f6f9}
  .n{color:#5f6b7a;font-size:13px;margin:6px 0}.ft{margin-top:14px;border-top:1px solid #e3e7ec;padding-top:8px;color:#5f6b7a;font-size:13px;display:flex;justify-content:space-between}
  .lg{display:flex;flex-wrap:wrap;gap:6px 20px;margin:14px 0 4px;font-size:13px;color:#4b5866}.lg span{display:inline-flex;align-items:center;gap:6px}.lg i{display:inline-block;width:18px;height:12px;border-radius:2px}
  tr{break-inside:avoid}@page{margin:12mm}</style></head><body>
  <span class="brand">GV One</span><h1>${esc(t.title)}</h1><p class="sub">${esc(t.subtitle)}</p>
  <table class="${team ? "team" : ""}"><thead>${head}</thead><tbody>${rows}</tbody></table>${t.notes.map((n) => `<p class="n">${esc(n)}</p>`).join("")}
  <div class="lg"><span><i style="background:${EXPORT_CELL.good}"></i>ดี 90 ขึ้นไป</span><span><i style="background:${EXPORT_CELL.ok}"></i>ปกติ 80 ถึง 89</span><span><i style="background:${EXPORT_CELL.watch}"></i>ช่วยพัฒนา ต่ำกว่า 80 (มีเครื่องหมาย !)</span><span>- ยังไม่มีคะแนนเดือนนั้น</span></div>${hasLow(t) ? `<p class="n" style="color:#212529;font-weight:600">${esc(LOW_NOTE)}</p>` : ""}
  <div class="ft"><span>ทำเมื่อ ${esc(date)} โดย HR</span><span>ข้อมูลภายในบริษัท ส่งต่อเฉพาะผู้ที่เกี่ยวข้อง</span></div>
  <script>window.onload=function(){window.print()}</script></body></html>`;
}

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

/** The chart pictures on plain pages, one per sheet, so the print dialog (or save as PDF) carries nothing but the chart. */
function printChartHtml(t: ExportTable, images: string[]): string {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(t.title)}</title><style>
  body{margin:0}img{display:block;width:100%;height:auto;break-after:page}img:last-child{break-after:auto}@page{margin:10mm;size:landscape}</style></head><body>
  ${images.map((src) => `<img src="${src}" alt="">`).join("")}
  <script>window.onload=function(){window.print()}</script></body></html>`;
}

/** The chart exactly as the picture will be drawn: the same canvas code, shown as an image. */
function ChartPreview({ t }: { t: ExportTable }) {
  const [urls, setUrls] = useState<string[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let dead = false;
    let made: string[] = [];
    setState("loading");
    // The old pictures are revoked by the cleanup below, so stop showing them while the new ones are drawn.
    setUrls([]);
    exportChartPng(t, madeOn())
      .then((blobs) => {
        if (dead) return;
        made = blobs.map((b) => URL.createObjectURL(b));
        setUrls(made);
        setState("ready");
      })
      .catch(() => !dead && setState("error"));
    return () => {
      dead = true;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [t]);
  if (t.monthLabels.length < 2) return <p className="rounded-lg border border-border bg-muted/50 p-4 text-sm text-muted-foreground">กราฟเทียบต้องเลือกอย่างน้อย 2 เดือน ติ๊กเดือนในข้อ 3 เพิ่ม</p>;
  if (state === "error") return <p className="rounded-lg border border-destructive/40 p-4 text-sm text-destructive">แสดงตัวอย่างกราฟไม่สำเร็จ ลองเลือกเดือนหรือแผนกใหม่</p>;
  if (state === "ready" && urls.length === 0) return <p className="rounded-lg border border-border bg-muted/50 p-4 text-sm text-muted-foreground">ยังไม่มีใครที่มีคะแนนทั้งเดือนแรกและเดือนสุดท้าย</p>;
  return (
    <div className="space-y-3" aria-busy={state === "loading"}>
      {/* On a phone the picture keeps a readable width and scrolls sideways instead of shrinking to nothing. */}
      {urls.map((u, i) => (
        <div key={u} className="overflow-x-auto rounded-lg border border-border bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element -- a blob made in the browser, not a file next/image can optimise */}
          <img src={u} alt={`ตัวอย่างกราฟ รูปที่ ${i + 1} จาก ${urls.length}`} className="w-full min-w-[720px]" />
        </div>
      ))}
      {state === "loading" && <p className="text-sm text-muted-foreground">กำลังสร้างตัวอย่าง…</p>}
    </div>
  );
}

async function saveExcel(t: ExportTable, file: string, date: string) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("รายงานประเมิน");
  const hasRank = t.rows.some((r) => r.rank !== null);
  const head = [...(hasRank ? ["ที่"] : []), t.nameHead, ...(hasRank ? ["แผนก"] : ["จำนวนคน"]), ...(t.showRaters ? ["จำนวนผู้ประเมิน"] : []), ...t.monthLabels, ...(t.showAverage ? ["เฉลี่ย"] : []), ...(t.showChange ? ["ขึ้นลงจากเดือนก่อน"] : []), "สถานะ"];
  ws.addRow([t.title]).font = { bold: true, size: 16 };
  ws.addRow([t.subtitle]);
  ws.addRow([]);
  const hr = ws.addRow(head);
  hr.font = { bold: true };
  hr.alignment = { horizontal: "center", vertical: "middle" };
  const first = (hasRank ? 4 : 3) + (t.showRaters ? 1 : 0);
  const argb = { good: "FFDFF1E6", ok: "FFFDF0CF", watch: "FFF9DCDC" } as const;
  for (const r of t.rows) {
    const row = ws.addRow([...(hasRank ? [r.rank ?? ""] : []), r.name, r.sub, ...(t.showRaters ? [r.raters ?? ""] : []), ...r.values.map((v) => v), ...(t.showAverage ? [r.average ?? ""] : []), ...(t.showChange ? [r.change ?? ""] : []), r.total ? "" : r.band ? EXPORT_WORD[r.band] : "-"]);
    r.values.forEach((v, i) => {
      const c = row.getCell(first + i);
      c.alignment = { horizontal: "center" };
      c.numFmt = t.format === "person" ? '0.00"%"' : "0.0";
      if (v !== null) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb[bandOfScore(v)] } };
    });
    if (r.total) row.font = { bold: true };
  }
  ws.addRow([]);
  for (const n of t.notes) ws.addRow([n]);
  ws.addRow([`ทำเมื่อ ${date} โดย HR ข้อมูลภายในบริษัท ส่งต่อเฉพาะผู้ที่เกี่ยวข้อง`]);
  head.forEach((_, i) => (ws.getColumn(i + 1).width = i === (hasRank ? 1 : 0) ? 26 : i === (hasRank ? 2 : 1) ? 18 : 13));
  ws.views = [{ state: "frozen", ySplit: 4 }];
  const buf = await wb.xlsx.writeBuffer();
  saveBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${file}.xlsx`);
}

function Section({ no, title, hint, children }: { no: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span className="grid size-6 place-items-center rounded-full bg-primary text-xs text-primary-foreground" aria-hidden="true">
          {no}
        </span>
        {title}
      </h3>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </section>
  );
}

function Chip({ on, onClick, disabled, children }: { on: boolean; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-disabled={disabled}
      onClick={() => !disabled && onClick()}
      className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm md:min-h-9", on ? "border-primary bg-accent font-semibold text-foreground" : "border-border bg-card", disabled && "cursor-not-allowed opacity-50")}
    >
      {on && <span aria-hidden="true">✓</span>}
      {children}
    </button>
  );
}

/** The clean sheet exactly as the picture, the Excel file and the print will show it. */
function Preview({ t }: { t: ExportTable }) {
  return t.format === "person" ? <PersonPreview t={t} /> : <TeamPreview t={t} />;
}

/** The person format as HR's group picture: blue header row, nickname, percent per month, one compact line per person. */
function PersonPreview({ t }: { t: ExportTable }) {
  const pages = pageRows(t.rows, PEOPLE_PER_PICTURE).length;
  const th = "bg-[#1976d2] p-1.5 font-bold text-white";
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-white p-4 text-[#212529]">
      <div className="min-w-[420px]">
        <div className="flex items-start justify-between gap-3 pb-2">
          <div>
            <h4 className="text-lg leading-snug font-bold">{t.title}</h4>
            <p className="text-sm text-[#4b5866]">{t.subtitle}</p>
          </div>
          {pages > 1 && <span className="shrink-0 text-xs font-semibold text-[#4b5866]">ได้ {pages} รูป รูปละไม่เกิน {PEOPLE_PER_PICTURE} คน</span>}
        </div>
        <div className="max-h-[28rem] overflow-y-auto overscroll-contain">
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-0">
              <tr className="text-xs">
                <th className={cn(th, "w-10")}>No.</th>
                <th className={cn(th, "text-left")}>{t.nameHead}</th>
                {t.showRaters && <th className={th}>จำนวนผู้ประเมิน</th>}
                {t.monthLabels.map((l) => (
                  <th key={l} className={th}>
                    {l}
                  </th>
                ))}
                {t.showAverage && <th className={th}>เฉลี่ย</th>}
                {t.showChange && <th className={th}>ขึ้นลง</th>}
                <th className={th}>สถานะ</th>
              </tr>
            </thead>
            <tbody>
              {t.rows.map((r, k) => (
                <tr key={k} className={cn("h-9 text-center tabular-nums", r.total ? "border-t-2 border-[#212529] bg-[#f4f6f9] font-bold" : "border-b border-[#e3e7ec]")}>
                  <td className="text-xs text-[#5f6b7a]">{r.rank ?? ""}</td>
                  <td className="pr-2 text-left font-semibold">{r.name}</td>
                  {t.showRaters && <td>{r.raters ?? "-"}</td>}
                  {r.values.map((v, i) => (
                    <td key={i} className="border-x-2 border-white font-bold whitespace-nowrap" style={v === null ? undefined : { background: EXPORT_CELL[bandOfScore(v)] }}>
                      {percentText(v)}
                      {v !== null && v < 80 ? <sup> !</sup> : null}
                    </td>
                  ))}
                  {t.showAverage && <td>{percentText(r.average)}</td>}
                  {t.showChange && <td className={cn("text-xs whitespace-nowrap", r.change === null || r.change === 0 ? "text-[#5f6b7a]" : r.change > 0 ? "text-[#1f6b3b]" : "text-[#a52121]")}>{changeText(r.change)}</td>}
                  <td className="text-xs font-semibold whitespace-nowrap">{r.total ? "" : r.band ? EXPORT_WORD[r.band] : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {t.rows.length === 0 && <p className="py-6 text-center text-sm text-[#5f6b7a]">ยังไม่ได้เลือกแผนกที่จะแสดง</p>}
        <p className="mt-2 text-xs text-[#5f6b7a]">ดี 90% ขึ้นไป (เขียว) · ปกติ 80% ถึง 89% (ส้ม) · ช่วยพัฒนา ต่ำกว่า 80% (แดง มีเครื่องหมาย !) · - ยังไม่มีคะแนนเดือนนั้น · สถานะคือของเดือนสุดท้ายในตาราง</p>
        {hasLow(t) && <p className="mt-1 text-sm font-semibold text-[#212529]">{LOW_NOTE}</p>}
      </div>
    </div>
  );
}

function TeamPreview({ t }: { t: ExportTable }) {
  const hasRank = t.rows.some((r) => r.rank !== null);
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-white p-4 text-[#212529]">
      <div className="min-w-[520px]">
        <div className="border-b-[3px] border-[#0d47a1] pb-2">
          <span className="inline-block rounded-md bg-[#0d47a1] px-2.5 text-sm leading-6 font-bold text-white">GV One</span>
          <h4 className="text-lg leading-snug font-bold">{t.title}</h4>
          <p className="text-sm text-[#4b5866]">{t.subtitle}</p>
        </div>
        <table className="mt-2 w-full border-collapse text-sm">
          <thead>
            <tr className="text-xs text-[#4b5866]">
              {hasRank && <th className="border-b-2 border-[#cfd6de] p-1.5">ที่</th>}
              <th className="border-b-2 border-[#cfd6de] p-1.5 text-left">{hasRank ? "ชื่อ" : "แผนก"}</th>
              {t.monthLabels.map((l) => (
                <th key={l} className="border-b-2 border-[#cfd6de] p-1.5">
                  {l}
                </th>
              ))}
              {t.showAverage && <th className="border-b-2 border-[#cfd6de] p-1.5">เฉลี่ย</th>}
              {t.showChange && <th className="border-b-2 border-[#cfd6de] p-1.5">ขึ้นลง</th>}
              <th className="border-b-2 border-[#cfd6de] p-1.5">สถานะ</th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, k) => (
              <tr key={k} className={cn("h-11 text-center tabular-nums", r.total ? "border-t-2 border-[#212529] bg-[#f4f6f9] font-bold" : "border-b border-[#e3e7ec]")}>
                {hasRank && <td className="w-8 text-xs text-[#5f6b7a]">{r.rank ?? ""}</td>}
                <td className="py-1 pr-2 text-left leading-snug">
                  <b className="block">{r.name}</b>
                  <small className="block text-xs font-normal text-[#5f6b7a]">{r.sub}</small>
                </td>
                {r.values.map((v, i) => (
                  <td key={i} className="border-x-2 border-white font-bold" style={v === null ? undefined : { background: EXPORT_CELL[bandOfScore(v)] }}>
                    {showNum(v)}
                    {v !== null && v < 80 ? <sup> !</sup> : null}
                  </td>
                ))}
                {t.showAverage && <td>{showNum(r.average)}</td>}
                {t.showChange && <td className={cn("text-xs whitespace-nowrap", r.change === null || r.change === 0 ? "text-[#5f6b7a]" : r.change > 0 ? "text-[#1f6b3b]" : "text-[#a52121]")}>{changeText(r.change)}</td>}
                <td className="text-xs font-semibold whitespace-nowrap">{r.band ? EXPORT_WORD[r.band] : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {t.rows.length <= 1 && <p className="py-6 text-center text-sm text-[#5f6b7a]">ยังไม่ได้เลือกแผนกที่จะแสดง</p>}
        {t.notes.map((n) => (
          <p key={n} className="mt-1 text-xs text-[#5f6b7a]">
            {n}
          </p>
        ))}
        <p className="mt-2 text-xs text-[#5f6b7a]">ดี 90 ขึ้นไป · ปกติ 80 ถึง 89 · ช่วยพัฒนา ต่ำกว่า 80 (มีเครื่องหมาย !)</p>
        {hasLow(t) && <p className="mt-1 text-sm font-semibold text-[#212529]">{LOW_NOTE}</p>}
      </div>
    </div>
  );
}

/**
 * "ส่งออกรายงาน" (mock-report-export-v3.html): HR picks the format (by team, or by person for the whole company), the months and
 * the departments, sees the clean sheet, and takes it as a picture for the LINE group, an Excel file, or a print / PDF page.
 * Display only: it reads the report's own numbers, nothing is recalculated or written.
 */
export function ExportDialog({
  data,
  open,
  onOpenChange,
  startDepts = [],
}: {
  data: DetailOverview;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** The departments the page is filtered to; the export starts with just those ticked (all when the page has no filter). */
  startDepts?: readonly string[];
}) {
  const input = useMemo(() => inputOf(data), [data]);
  // Every department with someone in the export, including people scored in earlier months who are not in this round.
  const departments = useMemo(() => [...new Set(input.people.map((p) => p.department))].sort((a, b) => a.localeCompare(b, "th")), [input.people]);
  const sizeOf = useMemo(() => new Map(data.teams.map((t) => [t.department, t.count])), [data.teams]);
  const n = input.labels.length;
  // Opens on what HR sends to the company group each month: everyone, by nickname, the latest three months side by side.
  const [format, setFormat] = useState<ExportFormat>("person");
  /** The numbers as a table (Excel too), or the same scores as vertical bars: the last month is the bar, the first a tick. */
  const [style, setStyle] = useState<"table" | "chart">("table");
  const [months, setMonths] = useState<number[]>(() => Array.from({ length: Math.min(3, n) }, (_, i) => n - Math.min(3, n) + i));
  const [depts, setDepts] = useState<string[]>(() => {
    const fromPage = departments.filter((d) => startDepts.includes(d));
    return fromPage.length > 0 ? fromPage : departments;
  });
  const [showAverage, setShowAverage] = useState(false);
  const [showChange, setShowChange] = useState(false);
  const [nameMode, setNameMode] = useState<ExportNameMode>("nickname");
  const [sort, setSort] = useState<ExportSort>("latest-desc");
  const [busy, setBusy] = useState<"png" | "xlsx" | null>(null);

  const picked = pickMonths(months, n);
  const table = useMemo(
    () => buildExportTable(input, { format, months: picked, departments: depts, showAverage, showChange, nameMode, sort, minTeamSize: MIN_TEAM_SIZE }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- picked is derived from months
    [input, format, months, depts, showAverage, showChange, nameMode, sort],
  );
  const chart = style === "chart";
  const chartInfo = useMemo(() => chartRows(table), [table]);
  const file = `${exportFileName(format, monthRangeText(input.labels, picked))}${chart ? "-กราฟ" : ""}`;
  const empty = chart ? !chartInfo.rows.some((r) => !r.total) : !table.rows.some((r) => !r.total);
  const pictures = chart ? (format === "person" ? chartPages(chartInfo.rows).length : 1) : format === "person" ? pageRows(table.rows, PEOPLE_PER_PICTURE).length : 1;
  const smallTeam = (d: string) => format === "team" && (sizeOf.get(d) ?? 0) < MIN_TEAM_SIZE;
  // The number on a department chip: people of this round for teams; for people, everyone the export would list for the months picked.
  const shownIn = (d: string) =>
    format === "team" ? (sizeOf.get(d) ?? 0) : input.people.filter((p) => p.department === d && (!p.optional || picked.some((m) => p.values[m] != null))).length;
  const toggleMonth = (i: number) => setMonths((m) => (m.includes(i) ? (m.length > 1 ? m.filter((x) => x !== i) : m) : [...m, i]));
  const toggleDept = (d: string) => setDepts((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d]));
  const allOn = departments.every((d) => depts.includes(d));

  async function run(kind: "png" | "xlsx") {
    setBusy(kind);
    try {
      if (kind === "png") {
        const blobs = chart ? await exportChartPng(table, madeOn()) : await exportPng(table, madeOn());
        for (let i = 0; i < blobs.length; i++) {
          // A short gap between files, or the browser may keep only the first download.
          if (i > 0) await new Promise((r) => setTimeout(r, 500));
          saveBlob(blobs[i]!, blobs.length > 1 ? `${file}-รูป${i + 1}.png` : `${file}.png`);
        }
        toast.success(
          blobs.length > 1
            ? `สร้างรูปภาพแล้ว ${blobs.length} รูป ถ้าได้ไฟล์ไม่ครบ กดอนุญาตให้เว็บนี้ดาวน์โหลดหลายไฟล์ แล้วกดดาวน์โหลดอีกครั้ง`
            : "สร้างรูปภาพแล้ว ส่งเข้ากลุ่มไลน์ได้เลย",
          blobs.length > 1 ? { duration: 10_000 } : undefined,
        );
      } else {
        await saveExcel(table, file, madeOn());
        toast.success("สร้างไฟล์ Excel แล้ว");
      }
    } catch (e) {
      // Errors here come from the browser or the Excel library (English); only the picture step has its own Thai one.
      toast.error(e instanceof Error && /[฀-๿]/.test(e.message) ? e.message : failText(kind === "png" ? "สร้างรูปภาพ" : "สร้างไฟล์ Excel"));
    } finally {
      setBusy(null);
    }
  }

  async function print() {
    // The window opens first, inside the click, or the browser takes it for a pop-up; the chart pictures fill it afterwards.
    const w = window.open("", "_blank");
    if (!w) {
      toast.error("เบราว์เซอร์ปิดหน้าต่างพิมพ์ไว้ อนุญาตป๊อปอัปของเว็บนี้แล้วกดอีกครั้ง");
      return;
    }
    let html: string;
    try {
      html = chart ? printChartHtml(table, await Promise.all((await exportChartPng(table, madeOn())).map(blobToDataUrl))) : printHtml(table, madeOn());
    } catch {
      w.close();
      toast.error(failText("สร้างหน้าพิมพ์"));
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-3xl">
        <SheetHeader>
          <SheetTitle>ส่งออกรายงานประเมิน</SheetTitle>
          <SheetDescription>
            เลือกแบบ เดือน และแผนก แผ่นด้านล่างจะเปลี่ยนตามทันที แล้วเลือกว่าจะเอาเป็นรูป Excel หรือพิมพ์ · รูปส่งกลุ่มไลน์ใช้คำว่า “ช่วยพัฒนา” สำหรับแถบต่ำกว่า 80 (หน้าจอรายงานใช้ “ควรดู”)
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-4 pb-24">
          <Section no={1} title="แบบรายงาน">
            <Segmented value={format} onChange={setFormat} label="แบบรายงาน" options={[{ value: "person", label: "แบบรายคน" }, { value: "team", label: "แบบแผนก" }]} />
            <p className="text-xs text-muted-foreground">
              {format === "team"
                ? "แผนกละบรรทัด พร้อมแถวสรุปทั้งบริษัท"
                : "หน้าตาเดียวกับรูปที่ HR ส่งกลุ่มบริษัททุกเดือน: ทุกคนเรียงจากคะแนนเดือนล่าสุด เป็น % ต่อเดือน ถ้าเลือกเดือนเดียวจะมีจำนวนผู้ประเมินด้วย"}
            </p>
            {format === "person" && (
              <p className="flex items-start gap-1.5 text-xs text-warning">
                <span aria-hidden="true">!</span>
                รูปนี้มีคะแนนของทุกคน ส่งเฉพาะกลุ่มที่ควรเห็น หรือเลือกแสดงรหัสพนักงานแทนชื่อในข้อ 5
              </p>
            )}
          </Section>
          <Section no={2} title="แสดงเป็น">
            <Segmented value={style} onChange={setStyle} label="แสดงเป็น" options={[{ value: "table", label: "ตัวเลขคะแนน" }, { value: "chart", label: "กราฟแท่งแนวตั้ง" }]} />
            <p className="text-xs text-muted-foreground">
              {chart
                ? "แท่งคือคะแนนเดือนสุดท้าย ขีดหนาคือเดือนแรก ใต้ชื่อบอกว่าขึ้นหรือลงกี่จุด ได้เป็นรูปภาพหรือพิมพ์ / PDF (Excel ใช้ได้กับแบบตัวเลขคะแนน) ต้องเลือกอย่างน้อย 2 เดือน"
                : "ตารางตัวเลขเป็น % ต่อเดือน ได้เป็นรูปภาพ Excel หรือพิมพ์ / PDF"}
            </p>
          </Section>
          <Section no={3} title="เดือนที่แสดง" hint={chart ? "เลือกเดือนแรกกับเดือนสุดท้ายที่จะเทียบ เดือนที่อยู่ตรงกลางจะขึ้นเป็นวงกลมเล็ก" : "เลือกได้หลายเดือน ระบบเรียงจากเก่าไปใหม่ให้ ต้องมีอย่างน้อย 1 เดือน"}>
            <div className="flex flex-wrap gap-2" role="group" aria-label="เดือนที่แสดง">
              {input.labels.map((l, i) => (
                <Chip key={`${l}-${i}`} on={months.includes(i)} onClick={() => toggleMonth(i)}>
                  {l}
                </Chip>
              ))}
              {n > 3 && (
                <button type="button" onClick={() => setMonths(Array.from({ length: 3 }, (_, i) => n - 3 + i))} className="min-h-11 px-2 text-sm text-primary md:min-h-9">
                  ล่าสุด 3 เดือน
                </button>
              )}
            </div>
          </Section>
          <Section no={4} title="แผนกที่แสดง" hint={format === "team" ? `แบบแผนกไม่แสดงแผนกที่มีไม่ถึง ${MIN_TEAM_SIZE} คน (กันเดาคะแนนรายคนได้) แบบรายคนแสดงทุกแผนก` : undefined}>
            <div className="flex flex-wrap gap-2" role="group" aria-label="แผนกที่แสดง">
              {departments.map((d) => (
                <Chip key={d} on={depts.includes(d) && !smallTeam(d)} disabled={smallTeam(d)} onClick={() => toggleDept(d)}>
                  {d} {shownIn(d)}
                </Chip>
              ))}
              <button type="button" onClick={() => setDepts(allOn ? [] : departments)} className="min-h-11 px-2 text-sm text-primary md:min-h-9">
                {allOn ? "ล้างทั้งหมด" : "เลือกทั้งหมด"}
              </button>
            </div>
          </Section>
          {/* The department chart always ends with the company bar, so it has nothing to tick here. */}
          {!(chart && format === "team") && (
          <Section no={5} title={chart ? "ในกราฟ" : "ในแผ่นรายงาน"}>
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <label className="flex min-h-11 items-center gap-2 md:min-h-9">
                <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={showAverage} onChange={(e) => setShowAverage(e.target.checked)} />
                {chart ? "แท่งค่าเฉลี่ยของทุกคนที่แสดง" : "คอลัมน์ค่าเฉลี่ยของเดือนที่เลือก"}
              </label>
              {!chart && (
                <label className="flex min-h-11 items-center gap-2 md:min-h-9">
                  <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={showChange} onChange={(e) => setShowChange(e.target.checked)} />
                  คอลัมน์ขึ้นลงจากเดือนก่อน
                </label>
              )}
            </div>
            {format === "person" && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                <span className="flex items-center gap-2">
                  ชื่อที่แสดง
                  <Segmented value={nameMode} onChange={setNameMode} label="ชื่อที่แสดง" options={[{ value: "nickname", label: "ชื่อเล่น" }, { value: "name", label: "ชื่อ-นามสกุล" }, { value: "code", label: "รหัสพนักงาน" }]} />
                </span>
                <span className="flex items-center gap-2">
                  เรียงตาม
                  <Segmented value={sort} onChange={setSort} label="เรียงตาม" options={[{ value: "latest-desc", label: "คะแนนสูงก่อน" }, { value: "latest-asc", label: "ต่ำก่อน" }, { value: "team", label: "ตามแผนก" }]} />
                </span>
              </div>
            )}
          </Section>
          )}
          <Section no={chart && format === "team" ? 5 : 6} title="หน้าตาที่จะส่งออก">
            {chart ? <ChartPreview t={table} /> : <Preview t={table} />}
          </Section>
        </div>
        <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-border bg-background px-4 py-3">
          <Button className="h-11 flex-1 sm:flex-none md:h-9" onClick={() => run("png")} disabled={busy !== null || empty}>
            <ImageDown className="size-4" />
            {busy === "png" ? "กำลังสร้างรูป…" : (<><span className="sm:hidden">รูปภาพ</span><span className="hidden sm:inline">ดาวน์โหลดเป็นรูปภาพ</span>{pictures > 1 && <span className="tabular-nums"> ({pictures} รูป)</span>}</>)}
          </Button>
          <Button variant="outline" className="h-11 flex-1 sm:flex-none md:h-9" onClick={() => run("xlsx")} disabled={busy !== null || empty || chart} title={chart ? "Excel ใช้ได้กับแบบตัวเลขคะแนน" : undefined}>
            <FileSpreadsheet className="size-4" /> {busy === "xlsx" ? "กำลังสร้างไฟล์…" : "Excel"}
          </Button>
          <Button variant="outline" className="h-11 flex-1 sm:flex-none md:h-9" onClick={print} disabled={empty}>
            <Printer className="size-4" />
            <span className="sm:hidden">พิมพ์ / PDF</span>
            <span className="hidden sm:inline">พิมพ์ / บันทึก PDF</span>
          </Button>
          <span className="hidden text-xs text-muted-foreground sm:ml-auto sm:inline">
            {chart ? "รูปภาพส่งเข้ากลุ่มไลน์ได้เลย Excel ใช้กับแบบตัวเลขคะแนน" : "รูปภาพส่งเข้ากลุ่มไลน์ได้เลย ทุกไฟล์มีตัวเลขเดียวกับแผ่นด้านบน"}
          </span>
        </div>
      </SheetContent>
    </Sheet>
  );
}
