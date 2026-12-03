"use client";

import Link from "next/link";
import { Check, ClipboardCheck, ChevronRight, Clock, ListChecks } from "lucide-react";

import { MobileScreen } from "./mobile-screen";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CardsLoadingState, EmptyState, ErrorState } from "@/components/shared/states";
import { useQuery } from "@tanstack/react-query";
import { useReviews } from "@/features/performance/hooks";
import { ReviewCard } from "@/features/performance/review-card";
import { fetchTasks } from "@/features/appraisal-round/api";
import { appraisalRoundKeys } from "@/features/appraisal-round/hooks";
import { RATER_LABEL, type TaskItem } from "@/features/appraisal-round/types";

function fmtDate(iso: string) {
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(iso));
}

/**
 * Lightweight mobile-first performance screen — my own review history plus
 * every campaign evaluation I've been asked to do (self/peer/manager/upward),
 * pending AND already-submitted so a finished one stays visible with
 * history instead of vanishing, instead of making phones fight the desktop
 * tab bar (campaigns/9-box/succession). Desktop keeps `PerformanceView`
 * with an equivalent "งานที่ต้องประเมิน" tab.
 */
export function MobilePerformanceView() {
  const { data } = useQuery({ queryKey: appraisalRoundKeys.tasks, queryFn: fetchTasks, retry: false, staleTime: 30_000 });
  const todoCount = (data?.data ?? []).filter((t) => t.roundStatus === "OPEN" && t.status !== "SUBMITTED").length;
  const hasTasks = (data?.data ?? []).some((t) => t.roundStatus === "OPEN");
  return (
    <MobileScreen title="ประเมิน" backHref="/dashboard" contentClassName="space-y-4 p-4">
      {hasTasks ? (
        // Two tabs instead of two stacked headings: the work waiting comes first, my own results are one tap away.
        <Tabs defaultValue="todo" className="space-y-4">
          <TabsList className="w-full group-data-horizontal/tabs:h-[54px]">
            <TabsTrigger value="todo" className="gap-1.5">
              งานที่ต้องทำ
              {todoCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-badge px-1 text-xs font-semibold text-badge-foreground">{todoCount}</span>
              )}
            </TabsTrigger>
            <TabsTrigger value="mine">ผลของฉัน</TabsTrigger>
          </TabsList>
          <TabsContent value="todo">
            <PendingSection />
          </TabsContent>
          <TabsContent value="mine">
            <MyReviews />
          </TabsContent>
        </Tabs>
      ) : (
        <MyReviews />
      )}
    </MobileScreen>
  );
}

/** Whole days from today (Asia/Bangkok) to the deadline date; 0 = last day, negative = past. */
function daysUntil(endIso: string): number {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  return Math.round((Date.parse(endIso.slice(0, 10)) - Date.parse(today)) / 86_400_000);
}

function dueLabel(days: number): string {
  if (days < 0) return "เลยกำหนด";
  if (days === 0) return "ครบกำหนดวันนี้";
  return `เหลือ ${days} วัน`;
}

/** Status is always a word plus an icon, never colour alone. */
function StatusChip({ submitted, days }: { submitted: boolean; days: number }) {
  if (submitted) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-success-muted px-2.5 py-1 text-xs font-semibold text-success">
        <Check className="size-3.5" aria-hidden="true" /> ส่งแล้ว
      </span>
    );
  }
  if (days < 0) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-destructive-muted px-2.5 py-1 text-xs font-semibold text-destructive">
        <Clock className="size-3.5" aria-hidden="true" /> {dueLabel(days)}
      </span>
    );
  }
  if (days <= 7) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-warning/10 px-2.5 py-1 text-xs font-semibold text-warning">
        <Clock className="size-3.5" aria-hidden="true" /> {dueLabel(days)}
      </span>
    );
  }
  return <span className="inline-flex shrink-0 rounded-sm bg-muted px-2.5 py-1 text-xs font-semibold text-foreground">รอทำ</span>;
}

/** My evaluation jobs in open rounds of the current evaluation system (the old campaign pages now only redirect). */
function PendingSection() {
  const { data, isLoading } = useQuery({ queryKey: appraisalRoundKeys.tasks, queryFn: fetchTasks, retry: false, staleTime: 30_000 });
  const items = (data?.data ?? []).filter((t) => t.roundStatus === "OPEN");

  if (isLoading || items.length === 0) return null;

  const withDays = items.map((item) => ({ item, days: item.endIso ? daysUntil(item.endIso) : Number.POSITIVE_INFINITY }));
  const todo = withDays.filter((x) => x.item.status !== "SUBMITTED").sort((a, b) => a.days - b.days);
  const done = withDays.filter((x) => x.item.status === "SUBMITTED");
  const total = items.length;
  const pct = Math.round((done.length / total) * 100);
  const nearest = todo[0];

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-accent p-4 text-foreground ring-1 ring-border">
        <p className="text-sm text-muted-foreground">งานประเมินของฉัน</p>
        <p className="mt-1 text-xl font-bold">
          {todo.length > 0 ? `ต้องประเมินอีก ${todo.length} คน` : "ประเมินครบทุกคนแล้ว"}
        </p>
        <div
          className="mt-3 h-2 overflow-hidden rounded-full bg-card"
          role="progressbar"
          aria-valuenow={done.length}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-label={`ส่งแล้ว ${done.length} จาก ${total} คน`}
        >
          <div className="h-full rounded-full bg-[#1976d2]" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          ส่งแล้ว {done.length} จาก {total} คน
          {nearest?.item.endIso ? ` · ปิดเร็วสุด ${fmtDate(nearest.item.endIso)} (${dueLabel(nearest.days)})` : ""}
        </p>
      </div>

      {todo.length > 0 && (
        <section className="space-y-2">
          <h2 className="flex items-center gap-1.5 text-base font-semibold text-foreground">
            <ListChecks className="size-4 text-[#1976d2]" aria-hidden="true" /> ต้องทำ ({todo.length})
          </h2>
          {todo.map(({ item, days }) => (
            <AssignmentRow key={item.id} item={item} days={days} />
          ))}
        </section>
      )}

      {done.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold text-foreground">ส่งแล้ว ({done.length})</h2>
          {done.map(({ item, days }) => (
            <AssignmentRow key={item.id} item={item} days={days} />
          ))}
        </section>
      )}
    </div>
  );
}

function AssignmentRow({ item, days }: { item: TaskItem; days: number }) {
  const initials = item.personName.replace(/\s*\(.*\)$/, "").split(/\s+/).map((w) => w.charAt(0)).join("").slice(0, 2);
  return (
    <Link
      href={`/appraisal/tasks/${item.id}`}
      className="flex items-center gap-3 gv-lg-card p-3.5 active:bg-muted"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
        {initials || "?"}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold text-foreground">{item.personName}</p>
        <p className="truncate text-sm text-muted-foreground">
          {RATER_LABEL[item.raterType] ?? item.raterType} · {item.roundName}
        </p>
        {item.endIso && <p className="text-sm text-muted-foreground">ปิดรอบ {fmtDate(item.endIso)}</p>}
      </div>
      <StatusChip submitted={item.status === "SUBMITTED"} days={days} />
      <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}

function MyReviews() {
  const { data, isLoading, isError, refetch } = useReviews("me");
  const reviews = data?.data ?? [];

  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading) return <CardsLoadingState cards={2} className="h-40" />;
  if (reviews.length === 0) {
    return <EmptyState icon={ClipboardCheck} title="ยังไม่มีผลประเมิน" description="ผลประเมินจากหัวหน้างานจะแสดงที่นี่" />;
  }
  return (
    <div className="space-y-3">
      {reviews.map((r) => (
        <ReviewCard key={r.id} review={r} />
      ))}
    </div>
  );
}
