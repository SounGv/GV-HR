"use client";

import { FileDown, Search, SlidersHorizontal, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

import type { DetailRoundOption } from "./detail-report-types";

/** One titled group of the filter bar: a small heading above its control, set apart from its neighbours by a rule. */
function Group({ title, htmlFor, hint, className, children }: { title: string; htmlFor?: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5 bg-card px-4 py-3", className)}>
      <label htmlFor={htmlFor} className="text-xs font-semibold tracking-normal text-muted-foreground">
        {title}
      </label>
      {children}
      {hint && <p className="hidden text-xs leading-snug text-muted-foreground lg:block">{hint}</p>}
    </div>
  );
}

/**
 * The filter bar at the top of the detailed report: a title strip (what is filtered, how many people, clear) over groups that each have
 * their own heading: รอบประเมิน, แผนก, ค้นหาคน and ส่งออก. The department and name filters stay in place on every tab and are switched
 * off, with the reason beside them, on the tabs they do not apply to, so the bar never jumps. Hidden when printing.
 */
export function ReportFilterBar({
  rounds,
  roundId,
  onRound,
  departments,
  dept,
  onDept,
  search,
  onSearch,
  filterable,
  shown,
  total,
  onExport,
}: {
  rounds: DetailRoundOption[];
  roundId: string | null;
  onRound: (id: string) => void;
  departments: string[];
  dept: string;
  onDept: (d: string) => void;
  search: string;
  onSearch: (s: string) => void;
  /** Whether the department and name filters apply to the tab on screen. */
  filterable: boolean;
  shown: number;
  total: number;
  onExport: () => void;
}) {
  const active = (dept ? 1 : 0) + (search.trim() ? 1 : 0);
  const off = "ใช้ได้ในแท็บ เทียบรอบ และ รายคน";
  return (
    <Card className="gap-0 overflow-hidden p-0 print:hidden" role="search" aria-label="ตัวกรองรายงาน">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-muted/40 px-4 py-2">
        <span className="inline-flex items-center gap-2 text-sm font-semibold">
          <SlidersHorizontal className="size-4 text-primary" aria-hidden="true" />
          ตัวกรอง
        </span>
        {active > 0 && filterable && (
          <span className="rounded-full bg-primary/10 px-2.5 text-xs leading-6 text-primary">
            กรองอยู่ {active} อย่าง · แสดง {shown} จาก {total} คน
          </span>
        )}
        {active > 0 && filterable && (
          <button
            type="button"
            onClick={() => {
              onDept("");
              onSearch("");
            }}
            className="inline-flex min-h-11 items-center gap-1 text-sm text-primary hover:underline md:min-h-8"
          >
            <X className="size-3.5" aria-hidden="true" />
            ล้างตัวกรอง
          </button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">ผู้ถูกประเมิน {total} คน · ไม่รวมคนที่ออกจากระบบแล้ว</span>
      </div>
      <div className="grid grid-cols-2 gap-px bg-border lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        <Group title="รอบประเมิน" htmlFor="rf-round" hint="คะแนนทั้งหน้าเป็นของรอบนี้" className="col-span-2 lg:col-span-1">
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
        </Group>
        <Group title="แผนก" htmlFor="rf-dept" hint={filterable ? undefined : off}>
          <Select value={dept || "__all"} onValueChange={(v) => onDept(!v || v === "__all" ? "" : (v as string))} disabled={!filterable} items={[{ value: "__all", label: "ทุกแผนก" }, ...departments.map((d) => ({ value: d, label: d }))]}>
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
        </Group>
        <Group title="ค้นหาคน" htmlFor="rf-search" hint={filterable ? undefined : off}>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input id="rf-search" value={search} onChange={(e) => onSearch(e.target.value)} disabled={!filterable} placeholder="ชื่อเล่น รหัส หรือแผนก" className="h-11 pl-8 md:h-9" />
          </div>
        </Group>
        <Group title="ส่งออก" className="col-span-2 lg:col-span-1">
          <Button variant="outline" className="h-11 justify-start md:h-9" onClick={onExport}>
            <FileDown className="size-4" /> ส่งออกรายงาน
          </Button>
        </Group>
      </div>
    </Card>
  );
}
