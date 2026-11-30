"use client";

import { useMemo, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { monthKeyLabel, presetRange, type CalendarPreset } from "./detail-report-rules";

/**
 * The two filter controls of the detailed report (mock-report-filters-v5.html): a year calendar to pick a range of months, and a
 * searchable tick list like Excel's column filter. Both keep a draft while open and change the page only on ตกลง.
 */

const TH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TRIGGER = "inline-flex min-h-11 w-full items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-sm data-[popup-open]:border-ring md:min-h-9";

export const rangeText = (start: number, end: number) => (start === end ? monthKeyLabel(start) : `${monthKeyLabel(start)} ถึง ${monthKeyLabel(end)}`);

/** Months on a year page: those with a round carry a dot and can be picked; the first press starts the range, the second ends it. */
export function MonthRangePicker({ available, value, onApply }: { available: number[]; value: { start: number; end: number }; onApply: (v: { start: number; end: number }) => void }) {
  const keys = useMemo(() => [...new Set(available)].sort((a, b) => a - b), [available]);
  const has = useMemo(() => new Set(keys), [keys]);
  const minYear = keys.length ? Math.floor(keys[0]! / 12) : Math.floor(value.end / 12);
  const maxYear = keys.length ? Math.floor(keys[keys.length - 1]! / 12) : Math.floor(value.end / 12);
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Math.floor(value.end / 12));
  const [draft, setDraft] = useState(value);
  const [first, setFirst] = useState<number | null>(null);
  const lo = Math.min(draft.start, draft.end);
  const hi = Math.max(draft.start, draft.end);
  const inRange = keys.filter((k) => k >= lo && k <= hi).length;

  const openWith = (o: boolean) => {
    if (o) {
      setDraft(value);
      setFirst(null);
      setYear(Math.floor(value.end / 12));
    }
    setOpen(o);
  };
  const press = (k: number) => {
    if (first === null) {
      setFirst(k);
      setDraft({ start: k, end: k });
    } else {
      setDraft({ start: Math.min(first, k), end: Math.max(first, k) });
      setFirst(null);
    }
  };
  const quick = (p: CalendarPreset) => {
    const r = presetRange(keys, p, year);
    if (r) {
      setDraft(r);
      setFirst(null);
    }
  };

  return (
    <Popover open={open} onOpenChange={openWith}>
      <PopoverTrigger className={cn(TRIGGER, "sm:w-auto sm:min-w-52")} aria-label={`ช่วงเวลา ${rangeText(value.start, value.end)}`}>
        <CalendarDays className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium tabular-nums">{rangeText(value.start, value.end)}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(21rem,calc(100vw-2rem))] gap-2 p-3">
        <div>
          <p className="text-sm font-semibold">เลือกช่วงเวลา</p>
          <p className="text-xs text-muted-foreground">{first === null ? "กดเดือนแรก แล้วกดเดือนสุดท้าย" : "กดเดือนสุดท้ายของช่วง"}</p>
        </div>
        <div className="flex items-center justify-between">
          <Button variant="outline" size="icon" className="size-11 md:size-9" disabled={year <= minYear} onClick={() => setYear((y) => y - 1)} aria-label="ปีก่อนหน้า">
            <ChevronLeft className="size-4" />
          </Button>
          <b className="text-base tabular-nums">{year}</b>
          <Button variant="outline" size="icon" className="size-11 md:size-9" disabled={year >= maxYear} onClick={() => setYear((y) => y + 1)} aria-label="ปีถัดไป">
            <ChevronRight className="size-4" />
          </Button>
        </div>
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label={`เดือนของปี ${year}`}>
          {TH_SHORT.map((m, i) => {
            const k = year * 12 + i;
            const ok = has.has(k);
            const edge = ok && (k === lo || k === hi);
            const mid = k > lo && k < hi;
            return (
              <button
                key={m}
                type="button"
                disabled={!ok}
                aria-pressed={edge}
                aria-label={`${m} ${year}${ok ? " มีรอบประเมิน" : " ไม่มีรอบประเมิน"}`}
                onClick={() => press(k)}
                className={cn(
                  "relative min-h-11 rounded-md border text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  !ok && "cursor-not-allowed border-transparent bg-muted text-muted-foreground/60",
                  ok && !edge && !mid && "border-border bg-card hover:border-primary",
                  ok && mid && "border-primary/30 bg-primary/10",
                  edge && "border-primary bg-primary font-semibold text-primary-foreground",
                )}
              >
                {m}
                {ok && <span className={cn("absolute bottom-1 left-1/2 size-1.5 -translate-x-1/2 rounded-full", edge ? "bg-primary-foreground" : "bg-primary")} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="inline-block size-1.5 rounded-full bg-primary" aria-hidden="true" />
          เดือนที่มีรอบประเมิน เดือนสีเทาไม่มีรอบ
        </p>
        <div className="flex flex-wrap gap-1.5">
          {([["3", "3 เดือนล่าสุด"], ["6", "6 เดือนล่าสุด"], ["year", `ทั้งปี ${year}`], ["all", "ทุกเดือน"]] as const).map(([p, t]) => (
            <button key={p} type="button" onClick={() => quick(p)} className="min-h-11 rounded-full border border-border bg-card px-3 text-xs hover:border-primary focus-visible:outline-2 focus-visible:outline-ring md:min-h-8">
              {t}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 border-t border-border pt-2.5">
          <span className="mr-auto text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {rangeText(lo, hi)} · {inRange} เดือนที่มีรอบ
          </span>
          <Button variant="outline" className="h-11 md:h-8" onClick={() => setOpen(false)}>
            ยกเลิก
          </Button>
          <Button
            className="h-11 md:h-8"
            disabled={inRange === 0}
            onClick={() => {
              onApply({ start: lo, end: hi });
              setOpen(false);
            }}
          >
            ตกลง
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** A searchable tick list, as in Excel's column filter. An empty `selected` means everything is shown. */
export function CheckListPicker({
  name,
  options,
  selected,
  onApply,
}: {
  name: string;
  options: { value: string; label: string; count?: number }[];
  selected: string[];
  onApply: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const all = options.map((o) => o.value);
  const current = selected.length === 0 ? all : selected;
  const term = q.trim().toLowerCase();
  const shown = options.filter((o) => !term || o.label.toLowerCase().includes(term));
  const allShown = shown.length > 0 && shown.every((o) => draft.has(o.value));
  const label = selected.length === 0 || selected.length === options.length ? `ทุก${name}` : selected.length === 1 ? (options.find((o) => o.value === selected[0])?.label ?? selected[0]) : `${selected.length} ${name}`;

  const openWith = (o: boolean) => {
    if (o) {
      setDraft(new Set(current));
      setQ("");
    }
    setOpen(o);
  };
  const toggle = (vals: string[], on: boolean) =>
    setDraft((d) => {
      const n = new Set(d);
      for (const v of vals) {
        if (on) n.add(v);
        else n.delete(v);
      }
      return n;
    });

  return (
    <Popover open={open} onOpenChange={openWith}>
      <PopoverTrigger className={cn(TRIGGER, "sm:w-auto sm:min-w-40")} aria-label={`${name}: ${label}`}>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] gap-0 p-0">
        <div className="relative border-b border-border p-2">
          <Search className="pointer-events-none absolute top-1/2 left-4.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            name={`report-filter-${name}`}
            autoComplete="off"
            spellCheck={false}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`ค้นหา${name}…`}
            aria-label={`ค้นหา${name}`}
            className="h-11 w-full rounded-md border border-input bg-background pr-3 pl-8 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 md:h-9 md:text-sm"
          />
        </div>
        <div className="max-h-72 overflow-y-auto overscroll-contain p-1.5">
          {shown.length === 0 ? (
            <p className="px-3 py-4 text-center text-sm text-muted-foreground">ไม่พบ{name}ที่ค้นหา</p>
          ) : (
            <>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2.5 text-sm font-semibold hover:bg-muted md:min-h-10">
                <Checkbox checked={allShown} onCheckedChange={(c) => toggle(shown.map((o) => o.value), c === true)} />
                (เลือกทั้งหมด{term ? "ที่ค้นเจอ" : ""})
              </label>
              {shown.map((o) => (
                <label key={o.value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2.5 text-sm hover:bg-muted md:min-h-10">
                  <Checkbox checked={draft.has(o.value)} onCheckedChange={(c) => toggle([o.value], c === true)} />
                  <span className="min-w-0 flex-1 break-words">{o.label}</span>
                  {o.count !== undefined && <span className="text-xs text-muted-foreground tabular-nums">{o.count} คน</span>}
                </label>
              ))}
            </>
          )}
        </div>
        <div className="flex items-center gap-2 border-t border-border p-2.5">
          <span className="mr-auto text-xs text-muted-foreground tabular-nums" aria-live="polite">
            เลือก {draft.size} จาก {options.length}
          </span>
          <Button variant="outline" className="h-11 md:h-8" onClick={() => setOpen(false)}>
            ยกเลิก
          </Button>
          <Button
            className="h-11 md:h-8"
            disabled={draft.size === 0}
            onClick={() => {
              onApply(draft.size === options.length ? [] : [...draft]);
              setOpen(false);
            }}
          >
            ตกลง
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
