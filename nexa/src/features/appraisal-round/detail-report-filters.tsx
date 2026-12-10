"use client";

import { FileDown, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { CheckListPicker, MonthRangePicker } from "./detail-report-pickers";

/** A control with a small heading above it, so every choice is named without a box around it. */
function Field({ title, className, children }: { title: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-sm font-semibold text-muted-foreground">{title}</span>
      {children}
    </div>
  );
}

/**
 * The filters under the tabs of the detailed report (mock-report-filters-v5.html), one row in the white bar with the tabs: the time
 * range on a year calendar and the departments as a searchable tick list on every tab, and a name search on the by-person tab, with
 * the export button at the end. The scores on the page are read from the round about the last month of the range. Chosen departments
 * show as chips that can be removed one by one. Hidden when printing.
 */
export function ReportFilterBar({
  calendar,
  departments,
  depts,
  onDepts,
  positions,
  poss,
  onPoss,
  search,
  onSearch,
  showSearch,
  shown,
  total,
  onExport,
  extra,
}: {
  calendar: { available: number[]; value: { start: number; end: number }; onApply: (v: { start: number; end: number }) => void };
  departments: { value: string; label: string; count: number }[];
  /** Chosen departments; empty means all of them. */
  depts: string[];
  onDepts: (next: string[]) => void;
  positions: { value: string; label: string; count: number }[];
  /** Chosen positions; empty means all of them. */
  poss: string[];
  onPoss: (next: string[]) => void;
  search: string;
  onSearch: (s: string) => void;
  /** True on the tab where the name search applies (by person). */
  showSearch: boolean;
  shown: number;
  total: number;
  onExport: () => void;
  /** Links shown just before the export button (9 Box Grid). */
  extra?: React.ReactNode;
}) {
  const active = depts.length > 0 || poss.length > 0 || (showSearch && search.trim() !== "");
  // Every chosen department and position as one chip that can be removed, departments first.
  const chips = [
    ...depts.map((d) => ({ key: `d:${d}`, label: d, remove: () => onDepts(depts.filter((x) => x !== d)) })),
    ...poss.map((p) => ({ key: `p:${p}`, label: p, remove: () => onPoss(poss.filter((x) => x !== p)) })),
  ];
  return (
    <div className="space-y-1.5 print:hidden">
      <div role="search" aria-label="ตัวกรองรายงาน" className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <Field title="ช่วงเวลา" className="min-w-40 flex-1 sm:flex-none">
          <MonthRangePicker available={calendar.available} value={calendar.value} onApply={calendar.onApply} />
        </Field>
        <Field title="แผนก" className="min-w-32 flex-1 sm:flex-none">
          <CheckListPicker name="แผนก" options={departments} selected={depts} onApply={onDepts} />
        </Field>
        <Field title="ตำแหน่ง" className="min-w-32 flex-1 sm:max-w-64 sm:flex-none">
          <CheckListPicker name="ตำแหน่ง" options={positions} selected={poss} onApply={onPoss} />
        </Field>
        {showSearch && (
          <>
            <Field title="ค้นหาคน" className="min-w-32 flex-1 sm:max-w-64">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input type="search" name="report-person-search" autoComplete="off" spellCheck={false} value={search} onChange={(e) => onSearch(e.target.value)} placeholder="ชื่อเล่น รหัส แผนก หรือตำแหน่ง…" aria-label="ค้นหาคน" className="h-11 pl-8 md:h-9" />
              </div>
            </Field>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          {extra}
          <Button variant="outline" className="h-11 md:h-9" onClick={onExport}>
            <FileDown className="size-4" /> ส่งออก
          </Button>
        </div>
      </div>
      {active && (
        <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground" aria-live="polite">
          {chips.slice(0, 4).map((c) => (
            <span key={c.key} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 pr-1 pl-3 text-sm text-foreground md:text-xs">
              {c.label}
              <button type="button" onClick={c.remove} className="relative grid size-7 place-items-center rounded-full hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-ring after:absolute after:-inset-2 after:content-[''] md:after:hidden" aria-label={`เอา ${c.label} ออก`}>
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </span>
          ))}
          {chips.length > 4 && <span className="text-sm md:text-xs">และอีก {chips.length - 4} รายการ</span>}
          <span className="ml-1 tabular-nums">แสดง {shown} จาก {total} คน</span>
          <button
            type="button"
            onClick={() => {
              onDepts([]);
              onPoss([]);
              onSearch("");
            }}
            className="inline-flex min-h-11 items-center gap-1 text-primary hover:underline md:min-h-8"
          >
            <X className="size-3.5" aria-hidden="true" />
            ล้างตัวกรอง
          </button>
        </div>
      )}
    </div>
  );
}
