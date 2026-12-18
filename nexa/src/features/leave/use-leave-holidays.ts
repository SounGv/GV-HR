"use client";

import { useMemo } from "react";
import { useHolidays } from "@/features/holiday/hooks";
import type { HolidaySet } from "./days";

/** The year in a "YYYY-MM-DD" form value, or null while the field is empty or half typed. */
function yearOf(date: string | undefined): number | null {
  const y = Number(date?.slice(0, 4));
  return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null;
}

/**
 * The company holidays that the leave form's day count must skip, for the years the chosen dates fall in.
 * Only a preview: the server counts again with the same list when the request is sent, so while the list is still
 * loading (or cannot be read) the form shows the count without holidays and the server's answer decides.
 */
export function useLeaveHolidays(start: string | undefined, end: string | undefined): HolidaySet {
  const first = yearOf(start) ?? new Date().getFullYear();
  const last = yearOf(end) ?? first;
  const a = useHolidays(first);
  const b = useHolidays(last, { enabled: last !== first });
  return useMemo(
    () => new Set([...(a.data?.data ?? []), ...(last !== first ? (b.data?.data ?? []) : [])].map((h) => h.date.slice(0, 10))),
    [a.data, b.data, first, last],
  );
}
