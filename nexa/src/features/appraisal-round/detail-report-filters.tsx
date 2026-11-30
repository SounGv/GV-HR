"use client";

import { FileDown, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

import type { RangePreset } from "./detail-report-rules";
import type { DetailRoundOption } from "./detail-report-types";

/** A control with a small heading above it, so every choice is named without a box around it. */
function Field({ title, htmlFor, className, children }: { title: string; htmlFor: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={htmlFor} className="text-xs font-semibold text-muted-foreground">
        {title}
      </label>
      {children}
    </div>
  );
}

/**
 * The filters under the tabs of the detailed report, kept to one light row: the round, and on the by-person tab the department and
 * a name search, with the export button at the end. No box, no title strip: each control has a small heading above it. The
 * department and name filters show only where they apply. Hidden when printing.
 */
export function ReportFilterBar({
  rounds,
  roundId,
  onRound,
  range,
  departments,
  dept,
  onDept,
  search,
  onSearch,
  showPeople,
  shown,
  total,
  onExport,
}: {
  rounds: DetailRoundOption[];
  roundId: string | null;
  onRound: (id: string) => void;
  /** The first month shown, among the rounds up to the chosen one, and the quick ranges (null when the range is a hand-picked one). */
  range: { options: { value: string; label: string }[]; fromValue: string; onFrom: (id: string) => void; preset: RangePreset | null; onPreset: (p: RangePreset) => void };
  departments: string[];
  dept: string;
  onDept: (d: string) => void;
  search: string;
  onSearch: (s: string) => void;
  /** True on the tab where the department and name filters apply. */
  showPeople: boolean;
  shown: number;
  total: number;
  onExport: () => void;
}) {
  const active = (dept ? 1 : 0) + (search.trim() ? 1 : 0);
  return (
    <div className="space-y-1.5 print:hidden">
      <div role="search" aria-label="ตัวกรองรายงาน" className="flex flex-wrap items-end gap-x-3 gap-y-2">
        {range.options.length > 1 && (
          <Field title="ช่วงเวลา จาก" htmlFor="rf-from" className="min-w-32 flex-1 sm:max-w-44">
            <Select value={range.fromValue} onValueChange={(v) => v && range.onFrom(v as string)} items={range.options}>
              <SelectTrigger id="rf-from" className="h-11 w-full md:h-9" aria-label="เดือนแรกที่ดู">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {range.options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <Field title={range.options.length > 1 ? "ถึง (รอบที่ดูคะแนน)" : "รอบประเมิน"} htmlFor="rf-round" className="min-w-32 flex-1 sm:min-w-40 sm:max-w-sm">
          <Select value={roundId ?? ""} onValueChange={(v) => v && onRound(v as string)} items={rounds.map((r) => ({ value: r.id, label: r.name }))}>
            <SelectTrigger id="rf-round" className="h-11 w-full md:h-9" aria-label="เลือกรอบ">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {rounds.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name} ({r.people} คน)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {range.options.length > 2 && (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted-foreground">ช่วงลัด</span>
            <div role="group" aria-label="ช่วงลัด" className="inline-flex gap-1">
              {(["3", "6", "all"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={range.preset === p}
                  onClick={() => range.onPreset(p)}
                  className={cn("min-h-11 rounded-full border px-3 text-sm whitespace-nowrap md:min-h-9", range.preset === p ? "border-primary bg-accent font-semibold" : "border-border bg-card")}
                >
                  {p === "all" ? "ทุกเดือน" : `${p} เดือน`}
                </button>
              ))}
            </div>
          </div>
        )}
        {showPeople && (
          <>
            <Field title="แผนก" htmlFor="rf-dept" className="min-w-32 flex-1 sm:max-w-56">
              <Select value={dept || "__all"} onValueChange={(v) => onDept(!v || v === "__all" ? "" : (v as string))} items={[{ value: "__all", label: "ทุกแผนก" }, ...departments.map((d) => ({ value: d, label: d }))]}>
                <SelectTrigger id="rf-dept" className="h-11 w-full md:h-9" aria-label="เลือกแผนก">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all">ทุกแผนก</SelectItem>
                  {departments.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field title="ค้นหาคน" htmlFor="rf-search" className="min-w-32 flex-1 sm:max-w-64">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input id="rf-search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="ชื่อเล่น รหัส หรือแผนก" className="h-11 pl-8 md:h-9" />
              </div>
            </Field>
          </>
        )}
        <Button variant="outline" className="ml-auto h-11 md:h-9" onClick={onExport}>
          <FileDown className="size-4" /> ส่งออก
        </Button>
      </div>
      {showPeople && active > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
          แสดง {shown} จาก {total} คน
          <button
            type="button"
            onClick={() => {
              onDept("");
              onSearch("");
            }}
            className="inline-flex min-h-11 items-center gap-1 text-primary hover:underline md:min-h-8"
          >
            <X className="size-3.5" aria-hidden="true" />
            ล้างตัวกรอง
          </button>
        </p>
      )}
    </div>
  );
}
