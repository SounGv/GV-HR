"use client";

import { displayName } from "@/lib/format";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { BarChart3, CalendarDays, CircleX, Clock, Download, FileSpreadsheet, ListFilter, Printer, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageActions } from "@/components/layout/page-chrome";
import { RowFace } from "./row-face";
import { MultiSelectField, type MultiSelectOption } from "@/components/shared/multi-select-field";
import { EmployeeSearch } from "./employee-search";
import { EmptyState, ErrorState, TableLoadingState } from "@/components/shared/states";
import { attendancePhotoThumbUrl } from "@/features/attendance/photo-url";
import { useAuth } from "@/features/auth/auth-context";
import { useOrgOptions } from "@/features/employee/hooks";
import { EMPLOYMENT_TYPES } from "@/features/employee/schema";
import { EMPLOYMENT_LABEL } from "@/features/employee/labels";
import type { EmploymentType } from "@/features/employee/types";
import { cn } from "@/lib/utils";
import { failText } from "@/lib/fail-text";
import { toCsv, downloadCsv } from "@/lib/csv";
import { REPORT_LABELS, REPORT_TYPES, REPORT_PERIOD_KIND, type ReportType } from "./schema";
import { REPORT_TYPE_PERMISSION } from "./permissions";
import { useCostCenters } from "@/features/cost-center/hooks";
import { useReports } from "./hooks";
import type { ReportParams } from "./api";
// recharts is one of the heaviest single dependencies in this bundle — lazy
// load it so the report table (the part people actually need first) doesn't
// wait on it, instead of a static import pulling it into /reports' initial JS.
const ReportSummaryChart = dynamic(
  () => import("./report-summary-chart").then((m) => m.ReportSummaryChart),
  { ssr: false, loading: () => <Skeleton className="h-[220px] w-full" /> },
);
import { ReportMobileCards } from "./report-mobile-cards";
import { PhotoCell, type PhotoPreview } from "./report-photo-cell";
import {
  DAILY_EXTRA_COUNT,
  ReportNoteCell,
  ReportStatusBadge,
  buildDailyColumns,
  dailyPhotoPreview,
  dailyRowBarClass,
  dailyRowClass,
  type DisplayColumn,
} from "./attendance-row-style";
import { useIsMobile } from "@/hooks/use-mobile";
import { cellValue, columnLabel, type ReportColumn, type ReportResult } from "./types";
import { EvaluationReportOverview, type EvalSection } from "./evaluation-report-overview";
import { Chip, QuickFilterBar } from "./quick-filter-bar";
import { applyQuickFilters, defaultSelection, periodPresets, QUICK_FILTERS, type QuickFilterSelection } from "./quick-filters";
import { LeaveEmployeeSheet, type LeaveSheetTarget } from "./leave-employee-sheet";

const YEAR_NOW = new Date().getFullYear();
const REPORT_YEARS = [YEAR_NOW, YEAR_NOW - 1, YEAR_NOW - 2, YEAR_NOW - 3];
function firstOfMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}
function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmtNum(v: string | number) {
  return typeof v === "number" ? v.toLocaleString("th-TH") : v;
}

/**
 * On-screen tables only: drop a column whose cell is empty ("-", blank) in every row, so a column nobody fills (break minutes,
 * a grade band that was never set) does not take space. A zero is a real value and keeps its column. The exports are not
 * filtered: they keep every column the service sent, in the order it sent them.
 */
function withoutEmptyColumns<C extends DisplayColumn>(columns: C[], rows: ReportResult["rows"]): C[] {
  if (rows.length === 0) return columns;
  const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || v === "-";
  return columns.filter((c) => rows.some((r) => !isEmpty(c.value ? c.value(r) : r[c.key])));
}

/** Photo cells hold a full base64 data URL — useless (and huge) as raw text
 * in a CSV/PDF export or an AI prompt, so those paths drop them. The Excel
 * export is the exception: it embeds them as real thumbnail images instead
 * (see addExcelSheet), since .xlsx is the format HR actually shares/archives
 * these reports in. */
function exportableColumns(result: ReportResult) {
  return result.columns.filter((c) => !c.photo);
}

/** data:image/<ext>;base64,<data> → the pieces exceljs needs, or null if the
 * cell has no photo ("-") or isn't a data URL for some other reason. */
function parseImageDataUrl(value: string | number | undefined): { base64: string; extension: "png" | "jpeg" } | null {
  if (typeof value !== "string") return null;
  const match = value.match(/^data:image\/(png|jpe?g);base64,(.+)$/i);
  if (!match) return null;
  const extension = match[1].toLowerCase().startsWith("png") ? "png" : "jpeg";
  return { base64: match[2], extension };
}

/** Render one report as a compact text table the AI can reason over. */
type Workbook = import("exceljs").Workbook;

type ExcelImage = { base64: string; extension: "png" | "jpeg" };

/** The report now carries photo URLs (not embedded base64). For an Excel
 * export, fetch each distinct photo once (a few at a time) and turn it into
 * the base64 that exceljs embeds, so the sheet still contains real images. A
 * value that is already a data URL is used as is; photos that fail to load are
 * left blank and counted. */
async function loadExcelImages(
  result: ReportResult,
): Promise<{ images: Map<string, ExcelImage>; failed: number }> {
  const images = new Map<string, ExcelImage>();
  const urls = new Set<string>();
  for (const c of result.columns) {
    if (!c.photo) continue;
    for (const row of result.rows) {
      const v = row[c.key];
      if (typeof v === "string" && v.startsWith("/api/")) urls.add(v);
    }
  }
  const queue = [...urls];
  let failed = 0;
  async function worker() {
    for (let url = queue.pop(); url !== undefined; url = queue.pop()) {
      try {
        // A 160px thumbnail is plenty for the 70px cell and is about 40 times smaller than the stored photo.
        const res = await fetch(attendancePhotoThumbUrl(url), { credentials: "same-origin" });
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
        const parsed = parseImageDataUrl(dataUrl);
        if (parsed) images.set(url, parsed);
        else failed++;
      } catch {
        failed++;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(10, urls.size) }, worker));
  return { images, failed };
}

/** Adds one sheet (real photo thumbnails embedded, not just dropped like
 * CSV/PDF) to an in-progress exceljs workbook — shared by both the
 * per-section "Excel" export and the combined "ส่งออกทั้งหมด" multi-sheet
 * export, so a single report and a multi-type bundle produce byte-identical
 * sheets either way. */
export async function addExcelSheet(workbook: Workbook, label: string, result: ReportResult) {
  const columns = result.columns; // photo columns included — embedded as real images below
  const PHOTO_PX = 70;
  const sheet = workbook.addWorksheet(label.slice(0, 31));
  sheet.columns = columns.map((c) => ({ header: columnLabel(c), key: c.key, width: c.photo ? 12 : 16 }));
  const { images, failed } = await loadExcelImages(result);
  if (failed > 0) toast.warning(`โหลดรูปไม่สำเร็จ ${failed} รูป ช่องรูปเหล่านั้นจะว่างในไฟล์ Excel`);

  for (const row of result.rows) {
    const textValues: Record<string, string | number> = {};
    for (const c of columns) {
      if (!c.photo) textValues[c.key] = row[c.key] ?? "";
    }
    const excelRow = sheet.addRow(textValues);
    excelRow.height = PHOTO_PX * 0.75; // px → pt

    columns.forEach((c, colIndex) => {
      if (!c.photo) return;
      const value = row[c.key];
      const image = typeof value === "string" && images.has(value) ? images.get(value)! : parseImageDataUrl(value);
      if (!image) return; // "-" (no photo taken) — leave the cell blank
      const imageId = workbook.addImage(image);
      sheet.addImage(imageId, {
        tl: { col: colIndex, row: excelRow.number - 1 },
        ext: { width: PHOTO_PX, height: PHOTO_PX },
      });
    });
  }
}

export function downloadWorkbook(workbook: Workbook, fileName: string) {
  return workbook.xlsx.writeBuffer().then((buffer) => {
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  });
}

/** One report type's own card: fetches its data, renders its table/empty/
 * loading states, and carries its own export + AI-summary controls — so
 * selecting several report types at once just stacks several of these,
 * instead of trying to force structurally unrelated tables (attendance vs.
 * payroll vs. leave) into one. */
function ReportSection({
  type,
  result: fullResult,
  isLoading,
  isError,
  refetch,
  from,
  to,
  canExport,
  onOpenPhoto,
}: {
  type: ReportType;
  result: ReportResult | undefined;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
  from: string;
  to: string;
  canExport: boolean;
  onOpenPhoto: (photo: PhotoPreview) => void;
}) {
  const [showExtraColumns, setShowExtraColumns] = useState(false);
  // A long report (the daily one has hundreds of rows, each with photos) draws 100 rows and a button for the next 100.
  const [rowLimit, setRowLimit] = useState(100);
  // The evaluation report page is a list of reports (Favpo's); the chosen one opens below it.
  const [evalSection, setEvalSection] = useState<EvalSection | null>(null);
  // Charts start hidden so the table is the first thing on screen; the button shows them.
  const [showChart, setShowChart] = useState(false);
  const isMobile = useIsMobile();
  // Leave report only: whose year to show in the side panel.
  const [leaveTarget, setLeaveTarget] = useState<LeaveSheetTarget | null>(null);
  // Chips above the table (late / early / off-site, leave type and status). They only narrow what is shown: exports follow the table.
  const filterGroups = QUICK_FILTERS[type];
  const [filterSel, setFilterSel] = useState<QuickFilterSelection>(() => defaultSelection(filterGroups));
  const filterActive = !!filterGroups && filterGroups.some((g) => filterSel[g.id] !== undefined);
  const result = useMemo<ReportResult | undefined>(() => {
    if (!fullResult || !filterActive) return fullResult;
    // Totals and the department chart describe every row, so they are dropped while a chip narrows the list.
    const rows = applyQuickFilters(filterGroups, filterSel, fullResult.rows);
    const leaveDays = type === "leave_detail" ? Math.round(rows.reduce((sum, r) => sum + (typeof r.days === "number" ? r.days : 0), 0) * 10) / 10 : null;
    return {
      ...fullResult,
      rows,
      summary: undefined,
      secondarySummary: undefined,
      footnote: leaveDays === null ? undefined : `รวม ${rows.length} ใบลา ${leaveDays} วัน (ลาเป็นชั่วโมงไม่รวมในจำนวนวัน)`,
    };
  }, [fullResult, filterActive, filterGroups, filterSel, type]);

  function exportCsv() {
    if (!result) return;
    const csv = toCsv(exportableColumns(result), result.rows);
    downloadCsv(`${type}-${from}_${to}`, csv);
    toast.success("ดาวน์โหลด CSV แล้ว");
  }

  // Building a big Excel or PDF file takes several seconds (photos are fetched one by one); a second tap used to start a second file.
  const exporting = useRef(false);

  async function exportExcel() {
    if (!result || exporting.current) return;
    exporting.current = true;
    const id = toast.loading("กำลังสร้างไฟล์ Excel อาจใช้เวลาสักครู่");
    try {
      const ExcelJS = (await import("exceljs")).default;
      const workbook = new ExcelJS.Workbook();
      await addExcelSheet(workbook, REPORT_LABELS[type], result);
      await downloadWorkbook(workbook, `${type}-${from}_${to}.xlsx`);
      toast.success("ดาวน์โหลด Excel แล้ว", { id });
    } catch {
      toast.error(failText("สร้างไฟล์ Excel"), { id });
    } finally {
      exporting.current = false;
    }
  }

  async function exportPdf() {
    if (!result || exporting.current) return;
    exporting.current = true;
    const id = toast.loading("กำลังสร้างไฟล์ PDF");
    try {
      await buildPdf();
      toast.success("ดาวน์โหลด PDF แล้ว", { id });
    } catch {
      toast.error(failText("สร้างไฟล์ PDF"), { id });
    } finally {
      exporting.current = false;
    }
  }

  async function buildPdf() {
    if (!result) return;
    const columns = exportableColumns(result);
    const { jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;
    const { registerThaiFont } = await import("@/lib/pdf-fonts");
    const { drawThaiText, thaiTableHooks } = await import("@/lib/pdf-thai");
    const doc = new jsPDF({ orientation: columns.length > 6 ? "landscape" : "portrait" });
    const fontName = await registerThaiFont(doc);
    doc.setFont(fontName);
    doc.setFontSize(12);
    // Thai-aware drawing: without it tone marks over vowels/tall consonants vanish ("ที่" → "ที").
    drawThaiText(doc, `${REPORT_LABELS[type]} (${from} - ${to})`, 14, 14);
    autoTable(doc, {
      startY: 20,
      head: [columns.map((c) => columnLabel(c))],
      body: result.rows.map((r) => columns.map((c) => String(r[c.key] ?? ""))),
      styles: { font: fontName, fontSize: 9 },
      headStyles: { font: fontName, fontStyle: "bold", fillColor: [15, 118, 110] },
      ...thaiTableHooks(doc),
    });
    doc.save(`${type}-${from}_${to}.pdf`);
  }

  // Daily attendance report: a focused default set of columns (extras behind a
  // toggle). Every other report shows its columns as the service sent them.
  const isDaily = type === "attendance_daily";
  const hasChart = !!result && ((result.summary?.length ?? 0) > 0 || (result.secondarySummary?.length ?? 0) > 0);
  // The monthly attendance report marks its less-used columns `extra`: hidden here until the button is pressed (exports keep them).
  const extraCount = !isDaily && result ? result.columns.filter((c) => c.extra).length : 0;
  const displayColumns: DisplayColumn[] = result
    ? withoutEmptyColumns(
        isDaily ? buildDailyColumns(result.columns, showExtraColumns) : showExtraColumns ? result.columns : result.columns.filter((c) => !c.extra),
        result.rows,
      )
    : [];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-base font-semibold">{REPORT_LABELS[type]}</h2>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {((isDaily && result && result.rows.length > 0) || extraCount > 0) && (
            <Button
              variant="outline"
              size="sm"
              className="h-11 md:h-8"
              aria-pressed={showExtraColumns}
              onClick={() => setShowExtraColumns((v) => !v)}
            >
              {showExtraColumns ? "ซ่อนคอลัมน์เพิ่ม" : `แสดงคอลัมน์เพิ่ม (${isDaily ? DAILY_EXTRA_COUNT : extraCount})`}
            </Button>
          )}
          {hasChart && (
            <Button variant="outline" size="sm" className="h-11 md:h-8" aria-pressed={showChart} onClick={() => setShowChart((v) => !v)}>
              <BarChart3 className="size-4" aria-hidden="true" /> {showChart ? "ซ่อนกราฟ" : "แสดงกราฟ"}
            </Button>
          )}
          {canExport && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-11 md:h-8"
                    disabled={!result || result.rows.length === 0}
                  />
                }
              >
                <Download className="size-4" /> ส่งออก
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={exportCsv}>CSV</DropdownMenuItem>
                <DropdownMenuItem onClick={exportExcel}>Excel (.xlsx)</DropdownMenuItem>
                <DropdownMenuItem onClick={exportPdf}>PDF</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {filterGroups && fullResult && fullResult.rows.length > 0 && (
        <QuickFilterBar
          groups={filterGroups}
          selection={filterSel}
          onChange={(id, key) => {
            setFilterSel((prev) => ({ ...prev, [id]: key }));
            setRowLimit(100);
          }}
          shown={result?.rows.length ?? 0}
          total={fullResult.rows.length}
        />
      )}

      {result?.truncatedFrom && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-status-late-border bg-status-late-bg px-4 py-3 text-sm text-status-late-fg"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            มีข้อมูลมากเกินกว่าจะแสดงทั้งหมด รายงานนี้จึงแสดงครบตั้งแต่{" "}
            {new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "UTC" }).format(
              new Date(`${result.truncatedFrom}T00:00:00.000Z`),
            )}{" "}
            เป็นต้นไป ลดช่วงวันที่ หรือเลือกแผนก/พนักงาน เพื่อดูส่วนที่ไม่ได้แสดง
          </p>
        </div>
      )}

      {showChart && result && result.summary && result.summary.length > 0 && (
        <ReportSummaryChart data={result.summary} label={result.summaryLabel} unit={result.summaryUnit} />
      )}
      {showChart && result && result.secondarySummary && result.secondarySummary.length > 0 && (
        <ReportSummaryChart
          data={result.secondarySummary}
          label={result.secondarySummaryLabel}
          unit={result.secondarySummaryUnit}
        />
      )}
      {result?.evaluation && <EvaluationReportOverview rounds={result.evaluation.rounds} section={evalSection} onSection={setEvalSection} />}

      {result?.evaluation && evalSection !== "people" ? null : isError ? (
        <ErrorState onRetry={refetch} />
      ) : isLoading ? (
        <TableLoadingState rows={8} />
      ) : !result || result.rows.length === 0 ? (
        filterActive && fullResult && fullResult.rows.length > 0 ? (
          <EmptyState icon={FileSpreadsheet} title="ไม่มีรายการตามที่เลือก" description="เลือก ทั้งหมด เพื่อดูทุกรายการในช่วงนี้" />
        ) : (
          <EmptyState icon={FileSpreadsheet} title="ยังไม่มีข้อมูลในช่วงนี้" description="ลองเปลี่ยนงวด ประเภทรายงาน หรือตัวกรองด้านบน" />
        )
      ) : (
        <>
          {isMobile === false && (
          <Card id="report-table" className="scroll-mt-48 gap-0 overflow-x-auto p-0">
            <Table>
              <TableHeader>
                {displayColumns.some((c) => c.group) && (
                  <TableRow className="hover:bg-transparent">
                    {groupSpans(displayColumns).map((g, gi) => (
                      <TableHead
                        key={gi}
                        colSpan={g.span}
                        className={cn(
                          "h-9 text-center leading-snug whitespace-nowrap",
                          g.group && "border-x border-border bg-muted/50 font-semibold text-foreground",
                          g.key === "code" && "sticky left-0 z-20 w-[72px] bg-card",
                          g.key === "name" && "sticky left-[72px] z-20 min-w-[160px] bg-card",
                        )}
                      >
                        <GroupHeading group={g.group} />
                      </TableHead>
                    ))}
                  </TableRow>
                )}
                <TableRow className="hover:bg-transparent">
                  {displayColumns.map((c) => {
                    // Long header sentences ("ไม่มีเวลาออกงาน (วัน)") wrap to 2
                    // lines instead of stretching every column that wide —
                    // the trailing "(unit)" moves to its own smaller, muted
                    // second line so the label itself stays the prominent part.
                    const unitMatch = c.label.match(/^(.+)\s\(([^)]+)\)$/);
                    return (
                      <TableHead
                        key={c.key}
                        className={cn(
                          "leading-snug whitespace-normal",
                          c.key !== "code" && c.key !== "name" && "max-w-[120px]",
                          c.numeric && "text-right",
                          // "รหัส"/"ชื่อ-สกุล" pin to the left edge on every
                          // report type — see service.ts, both keys are always
                          // present and always first/second, in that order —
                          // so scrolling a wide table right never loses track
                          // of which row belongs to whom.
                          c.key === "code" && "sticky left-0 z-20 w-[72px] bg-card",
                          c.key === "name" && "sticky left-[72px] z-20 min-w-[160px] bg-card ",
                        )}
                      >
                        {unitMatch ? (
                          <>
                            {unitMatch[1]}
                            <span className="block text-xs font-medium text-muted-foreground">({unitMatch[2]})</span>
                          </>
                        ) : (
                          c.label
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rows.slice(0, rowLimit).map((row, i) => {
                  const rowTone = isDaily ? dailyRowClass(row) : undefined;
                  const rowBar = isDaily ? dailyRowBarClass(row) : undefined;
                  // Pinned cells need the row's own tint, otherwise they cover it with the card colour.
                  const pinnedBg = rowTone ? "bg-inherit" : "bg-card";
                  return (
                    <TableRow key={i} className={rowTone}>
                      {displayColumns.map((c, ci) => {
                        const photo = isDaily && c.photo ? dailyPhotoPreview(row, c.key, "") : null;
                        return (
                          <TableCell
                            key={c.key}
                            className={cn(
                              c.numeric && "text-right tabular-nums",
                              c.dashZero && row[c.key] === 0 && "text-muted-foreground",
                              ci === 0 && rowBar,
                              c.key === "code" && `sticky left-0 z-10 w-[72px] ${pinnedBg}`,
                              c.key === "name" &&
                                `sticky left-[72px] z-10 min-w-[160px] ${pinnedBg} `,
                            )}
                          >
                            {c.photo ? (
                              <PhotoCell url={row[c.key]} onOpen={onOpenPhoto} title={photo?.title} lines={photo?.lines} />
                            ) : type === "leave" && c.key === "name" ? (
                              <span className="flex items-center gap-2">
                                <RowFace row={row} />
                                <button
                                  type="button"
                                  onClick={() => setLeaveTarget({ code: String(row.code), name: String(row.name) })}
                                  className="min-h-8 text-left font-medium text-primary underline-offset-2 hover:underline"
                                >
                                  {row.name}
                                </button>
                              </span>
                            ) : isDaily && c.key === "status" ? (
                              <ReportStatusBadge statusKey={String(row.statusKey ?? "")} fallback={row.status} />
                            ) : isDaily && c.key === "note" ? (
                              <ReportNoteCell row={row} value={row.note} />
                            ) : c.key === "name" && row._empId ? (
                              <span className="flex items-center gap-2">
                                <RowFace row={row} />
                                {fmtNum(c.value ? c.value(row) : row[c.key])}
                              </span>
                            ) : (
                              fmtNum(c.value ? c.value(row) : cellValue(c, row))
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
          )}
          {isMobile === true && (
            <ReportMobileCards
              result={result}
              onOpenPhoto={onOpenPhoto}
              columns={displayColumns}
              isDaily={isDaily}
              onOpenName={
                type === "leave" ? (row) => setLeaveTarget({ code: String(row.code), name: String(row.name) }) : undefined
              }
            />
          )}
        </>
      )}

      {result && !(result.evaluation && evalSection !== "people") && result.rows.length > rowLimit && (
        <Button variant="outline" className="hidden h-9 w-full md:flex" onClick={() => setRowLimit((n) => n + 100)}>
          แสดงเพิ่ม (เหลือ {result.rows.length - rowLimit} จาก {result.rows.length})
        </Button>
      )}

      {result && result.rows.length > 0 && (
        <p className="text-sm text-muted-foreground">{result.footnote ?? `รวม ${result.rows.length} รายการ`}</p>
      )}

      {type === "leave" && result?.year != null && (
        <LeaveEmployeeSheet target={leaveTarget} year={result.year} onClose={() => setLeaveTarget(null)} />
      )}

    </section>
  );
}

/** Status groups of the monthly attendance report carry an icon beside the word, so the meaning never rests on colour. */
const GROUP_ICON: Record<string, typeof Clock> = { มาสาย: Clock, ขาดงาน: CircleX, "ลา (วัน)": CalendarDays };

function GroupHeading({ group }: { group: string | undefined }) {
  const Icon = group ? GROUP_ICON[group] : undefined;
  if (!Icon) return <>{group}</>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {group}
    </span>
  );
}

/** Runs of neighbouring columns with the same `group` become one wide heading cell; the rest stay single empty cells. */
function groupSpans(columns: ReportColumn[]): { key: string; group: string | undefined; span: number }[] {
  const out: { key: string; group: string | undefined; span: number }[] = [];
  for (const c of columns) {
    const last = out[out.length - 1];
    if (c.group && last && last.group === c.group) last.span++;
    else out.push({ key: c.key, group: c.group, span: 1 });
  }
  return out;
}

export function ReportView() {
  // singleBranch: no สาขา filter while the company has one branch (lib/branch-mode.ts); nothing could be narrowed by it.
  const { can, singleBranch } = useAuth();
  const canExport = can("report:export");
  // Some report types need more than report:read. Hide them with the same table the API checks
  // (./permissions.ts) so the list never offers a report that answers 403.
  const visibleReportTypes = REPORT_TYPES.filter((t) => {
    const needed = REPORT_TYPE_PERMISSION[t];
    return !needed || can(needed);
  });

  // Nav/quick-menu links deep-link here via ?view=<ReportType>, or a
  // comma-joined list of several (e.g. "รายงานการเข้างาน" → /reports?view=attendance,
  // "ขอดูลา+OT คู่กัน" → ?view=leave,overtime).
  const router = useRouter();
  const searchParams = useSearchParams();
  function typesFromUrl(): ReportType[] {
    const raw = searchParams.get("view");
    const ids = raw ? raw.split(",") : [];
    const valid = ids.filter((id): id is ReportType => (REPORT_TYPES as readonly string[]).includes(id));
    return valid.length ? valid : ["employees"];
  }
  const [types, setTypesState] = useState<ReportType[]>(() => typesFromUrl());
  function setTypes(next: ReportType[]) {
    const safe: ReportType[] = next.length ? next : ["employees"];
    setTypesState(safe);
    router.replace(`/reports?view=${safe.join(",")}`, { scroll: false });
  }
  // The sidebar's report submenu items all route to this same /reports page
  // with a different ?view=, so Next.js doesn't remount this component
  // between clicks (same route, just a query-string change) — the useState
  // initializer above only fires once. Re-sync on every searchParams change
  // so switching submenu items while already here actually switches the
  // report instead of being a no-op.
  // ?from=&to= lets other pages open one exact range (the home chart opens one day).
  const [from, setFrom] = useState<string>(() => searchParams.get("from") ?? firstOfMonth());
  const [to, setTo] = useState<string>(() => searchParams.get("to") ?? searchParams.get("from") ?? todayStr());
  const [departmentIds, setDepartmentIds] = useState<string[]>([]);
  // ?employmentType= (repeatable) opens the report with those employment types already chosen (the chat's daily-staff link).
  const [employmentTypes, setEmploymentTypes] = useState<string[]>(() =>
    searchParams.getAll("employmentType").filter((t): t is (typeof EMPLOYMENT_TYPES)[number] => (EMPLOYMENT_TYPES as readonly string[]).includes(t)),
  );
  // Same deep-link convention as "view" above — the command palette's
  // employee search links here with ?employeeId= when you're already on
  // the reports page, so picking a person filters the current report
  // instead of navigating away to their profile.
  const initialEmployeeId = searchParams.get("employeeId");
  const [employeeIds, setEmployeeIds] = useState<string[]>(initialEmployeeId ? [initialEmployeeId] : []);
  // useState's initializer only runs on first mount — if you're already on
  // /reports and AI/palette push a new query without remounting, re-sync view,
  // dates, employment type, and employee from the URL (same pattern as admin tabs).
  useEffect(() => {
    setTypesState(typesFromUrl());
    const urlFrom = searchParams.get("from");
    const urlTo = searchParams.get("to");
    if (urlFrom) setFrom(urlFrom);
    if (urlTo || urlFrom) setTo(urlTo ?? urlFrom!);
    const urlEmployment = searchParams
      .getAll("employmentType")
      .filter((t): t is (typeof EMPLOYMENT_TYPES)[number] => (EMPLOYMENT_TYPES as readonly string[]).includes(t));
    if (urlEmployment.length) setEmploymentTypes(urlEmployment);
    const urlEmployeeId = searchParams.get("employeeId");
    if (urlEmployeeId) setEmployeeIds([urlEmployeeId]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [costCenterIds, setCostCenterIds] = useState<string[]>([]);
  const [photoPreview, setPhotoPreview] = useState<PhotoPreview | null>(null);
  // The five narrowing filters live behind one button; the panel opens by itself when a link arrives with one already set.
  const activeFilterCount =
    (departmentIds.length ? 1 : 0) +
    (employmentTypes.length ? 1 : 0) +
    (employeeIds.length ? 1 : 0) +
    (branchIds.length ? 1 : 0) +
    (costCenterIds.length ? 1 : 0);
  const [filtersOpen, setFiltersOpen] = useState(() => !!initialEmployeeId || employmentTypes.length > 0);
  function clearFilters() {
    setDepartmentIds([]);
    setEmploymentTypes([]);
    setEmployeeIds([]);
    setBranchIds([]);
    setCostCenterIds([]);
  }

  // Every selected report type shares one period control — if they disagree
  // on "month" vs "year" vs "none" this just goes with the first type's kind,
  // which only matters in the (rare) case of mixing e.g. a month-grained and
  // a year-grained report in one go.
  const periodKind = REPORT_PERIOD_KIND[types[0]];
  const selectedYear = Number(from.slice(0, 4)) || YEAR_NOW;
  function setYear(y: number) {
    setFrom(`${y}-01-01`);
    setTo(`${y}-12-31`);
  }

  const { data: orgData } = useOrgOptions();
  // Narrow departments by the selected branch(es), same reasoning as the
  // employee picker below — a department's own branchId decides membership.
  const departments = (orgData?.data.departments ?? []).filter(
    (d) => branchIds.length === 0 || (d.branchId != null && branchIds.includes(d.branchId)),
  );
  const branches = orgData?.data.branches ?? [];
  // Narrow the picker by whichever of the branch/department/employment-type/
  // cost-center filters are already active, so it doesn't keep offering
  // people the chosen filters have already excluded from the report itself.
  const employees = (orgData?.data.managers ?? [])
    .filter((e) => branchIds.length === 0 || (e.branchId != null && branchIds.includes(e.branchId)))
    .filter((e) => departmentIds.length === 0 || (e.departmentId != null && departmentIds.includes(e.departmentId)))
    .filter((e) => employmentTypes.length === 0 || employmentTypes.includes(e.employmentType))
    .filter((e) => costCenterIds.length === 0 || (e.costCenterId != null && costCenterIds.includes(e.costCenterId)))
    .sort((a, b) => `${a.firstName}${a.lastName}`.localeCompare(`${b.firstName}${b.lastName}`, "th"));
  // Departments/employees picked before narrowing by a sibling filter can
  // fall outside the now-narrowed list — both just lose the no-longer-valid
  // entries instead of resetting the whole filter to empty.
  useEffect(() => {
    if (!orgData || departmentIds.length === 0) return;
    const validIds = new Set(departments.map((d) => d.id));
    setDepartmentIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchIds, orgData]);
  useEffect(() => {
    if (!orgData || employeeIds.length === 0) return;
    const validIds = new Set(employees.map((e) => e.id));
    setEmployeeIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchIds, departmentIds, employmentTypes, costCenterIds, orgData]);
  const { data: costCenterData } = useCostCenters();
  const costCenters = costCenterData?.data ?? [];

  const sharedFilters: Omit<ReportParams, "type"> = {
    from,
    to,
    departmentId: departmentIds.length ? departmentIds : undefined,
    employmentType: employmentTypes.length ? employmentTypes : undefined,
    employeeId: employeeIds.length ? employeeIds : undefined,
    branchId: branchIds.length ? branchIds : undefined,
    costCenterId: costCenterIds.length ? costCenterIds : undefined,
  };
  const results = useReports(types.map((t) => ({ type: t, ...sharedFilters })));
  const anyResult = results.some((r) => (r.data?.data?.rows.length ?? 0) > 0);

  // One file at a time: a second tap used to start a second build of the same workbook.
  const exportingAll = useRef(false);

  async function exportAllExcel() {
    if (exportingAll.current) return;
    exportingAll.current = true;
    const id = toast.loading("กำลังสร้างไฟล์ Excel อาจใช้เวลาสักครู่");
    try {
      const ExcelJS = (await import("exceljs")).default;
      const workbook = new ExcelJS.Workbook();
      let any = false;
      for (let i = 0; i < types.length; i++) {
        const result = results[i].data?.data;
        if (!result || result.rows.length === 0) continue;
        await addExcelSheet(workbook, REPORT_LABELS[types[i]], result);
        any = true;
      }
      if (!any) {
        toast.dismiss(id);
        return;
      }
      await downloadWorkbook(workbook, `reports-${from}_${to}.xlsx`);
      toast.success("ดาวน์โหลด Excel แล้ว (รวมทุกหัวข้อที่เลือก)", { id });
    } catch {
      toast.error(failText("สร้างไฟล์ Excel"), { id });
    } finally {
      exportingAll.current = false;
    }
  }

  const employeeOptions: MultiSelectOption[] = employees.map((e) => ({
    value: e.id,
    label: `${displayName(e)} · ${e.employeeCode}`,
  }));
  const departmentOptions: MultiSelectOption[] = departments.map((d) => ({ value: d.id, label: d.name }));
  const employmentOptions: MultiSelectOption[] = EMPLOYMENT_TYPES.map((t) => ({ value: t, label: EMPLOYMENT_LABEL[t as EmploymentType] }));
  const branchOptions: MultiSelectOption[] = branches.map((b) => ({ value: b.id, label: b.name }));
  const costCenterOptions: MultiSelectOption[] = costCenters.map((c) => ({ value: c.id, label: c.name }));
  const reportTypeOptions: MultiSelectOption[] = visibleReportTypes.map((t) => ({ value: t, label: REPORT_LABELS[t] }));

  const reportButtons = (
    <>
      {canExport && types.length > 1 && (
        <Button variant="outline" size="sm" className="h-11 md:h-8" onClick={exportAllExcel} disabled={!anyResult}>
          <Download className="size-4" /> ส่งออกทั้งหมด (Excel)
        </Button>
      )}
      <Button variant="outline" size="sm" className="h-11 md:h-8" onClick={() => window.print()} disabled={!anyResult}>
        <Printer className="size-4" /> พิมพ์
      </Button>
    </>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <MultiSelectField
            label="หัวข้อรายงาน"
            placeholder="เลือกหัวข้อรายงาน"
            options={reportTypeOptions}
            selected={types}
            onChange={(next) => setTypes(next as ReportType[])}
          />

          {periodKind === "month" && (
            <>
              <div className="space-y-1">
                <label className="text-sm text-muted-foreground">ตั้งแต่วันที่</label>
                <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-[160px]" />
              </div>
              <div className="space-y-1">
                <label className="text-sm text-muted-foreground">ถึงวันที่</label>
                <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="w-[160px]" />
              </div>
              <div role="group" aria-label="ช่วงวันที่ลัด" className="flex flex-wrap items-center gap-2">
                {periodPresets(from, todayStr()).map((p) => (
                  <Chip
                    key={p.key}
                    pressed={from === p.from && to === p.to}
                    onClick={() => {
                      setFrom(p.from);
                      setTo(p.to);
                    }}
                  >
                    {p.label}
                  </Chip>
                ))}
              </div>
            </>
          )}
          {periodKind === "year" && (
            <div className="space-y-1">
              <label className="text-sm text-muted-foreground">ปี</label>
              <Select value={String(selectedYear)} onValueChange={(v) => setYear(v ? Number(v) : YEAR_NOW)}>
                <SelectTrigger className="min-w-[120px] w-auto max-w-[320px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  {REPORT_YEARS.map((y) => (
                    <SelectItem key={y} value={String(y)}>
                      ปี {y + 543}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <Button
            variant="outline"
            size="sm"
            className="h-11 md:h-8"
            aria-expanded={filtersOpen}
            aria-controls="report-filters"
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <ListFilter className="size-4" aria-hidden="true" />
            {activeFilterCount > 0 ? `ตัวกรอง (${activeFilterCount})` : "ตัวกรอง"}
          </Button>
          {activeFilterCount > 0 && (
            <Button variant="ghost" size="sm" className="h-11 md:h-8" onClick={clearFilters}>
              ล้างตัวกรอง
            </Button>
          )}
          {/* On a computer these two go up into the band beside the tabs; phones keep them here. */}
          <div className="flex items-center gap-2 md:hidden">{reportButtons}</div>
          <PageActions desktopOnly>{reportButtons}</PageActions>
        </div>
      </div>

      <div className="print:hidden">
        <EmployeeSearch
          options={employeeOptions}
          selected={employeeIds}
          onChange={setEmployeeIds}
          hasOtherFilters={departmentIds.length + employmentTypes.length + branchIds.length + costCenterIds.length > 0}
        />
      </div>

      <div id="report-filters" hidden={!filtersOpen} className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-3 print:hidden">
        <MultiSelectField label="แผนก" placeholder="ทุกแผนก" options={departmentOptions} selected={departmentIds} onChange={setDepartmentIds} />
        <MultiSelectField label="ประเภทการจ้าง" placeholder="ทุกประเภท" options={employmentOptions} selected={employmentTypes} onChange={setEmploymentTypes} />
        <MultiSelectField label="พนักงาน" placeholder="ทุกคน" options={employeeOptions} selected={employeeIds} onChange={setEmployeeIds} />
        {!singleBranch && (
          <MultiSelectField label="สาขา" placeholder="ทุกสาขา" options={branchOptions} selected={branchIds} onChange={setBranchIds} />
        )}
        <MultiSelectField
          label="ศูนย์ต้นทุน"
          placeholder="ทุกศูนย์ต้นทุน"
          options={costCenterOptions}
          selected={costCenterIds}
          onChange={setCostCenterIds}
        />
      </div>

      {types.map((t, i) => (
        <ReportSection
          key={t}
          type={t}
          result={results[i].data?.data}
          isLoading={results[i].isLoading}
          isError={results[i].isError}
          refetch={() => results[i].refetch()}
          from={from}
          to={to}
          canExport={canExport}
          onOpenPhoto={setPhotoPreview}
        />
      ))}

      <Dialog open={!!photoPreview} onOpenChange={(open) => !open && setPhotoPreview(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{photoPreview?.title ?? "รูปถ่ายลงเวลา"}</DialogTitle>
            {photoPreview?.lines && photoPreview.lines.length > 0 && (
              <DialogDescription>
                {photoPreview.lines.map((line, i) => (
                  <span key={i} className="block">
                    {line}
                  </span>
                ))}
              </DialogDescription>
            )}
          </DialogHeader>
          {photoPreview && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photoPreview.url}
              alt={photoPreview.title ?? "รูปถ่ายลงเวลา"}
              className="w-full rounded-lg object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
