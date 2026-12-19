"use client";

import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { fetchHolidays } from "@/features/holiday/api";
import { holidayKeys } from "@/features/holiday/hooks";
import { holidayYears, type HolidaySet } from "./days";

/**
 * The company holidays that the leave form's day count must skip, for every year the chosen dates run through.
 * Only a preview: the server counts again with the same list when the request is sent, so while the list is still
 * loading (or cannot be read) the form shows the count without holidays and the server's answer decides.
 */
export function useLeaveHolidays(start: string | undefined, end: string | undefined): HolidaySet {
  const years = holidayYears(start, end);
  const results = useQueries({
    queries: (years.length > 0 ? years : [new Date().getFullYear()]).map((year) => ({
      queryKey: holidayKeys.list(year),
      queryFn: () => fetchHolidays(year),
      placeholderData: (prev: Awaited<ReturnType<typeof fetchHolidays>> | undefined) => prev,
    })),
  });
  const dates = results.flatMap((r) => r.data?.data ?? []).map((h) => h.date.slice(0, 10));
  const key = dates.join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => new Set(dates), [key]);
}
