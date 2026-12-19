"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import { ArrowLeft, ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";
import { CartesianGrid, Legend, PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar, BarChart } from "recharts";

import { EmptyState, ErrorState, TableLoadingState } from "@/components/shared/states";
import { PersonAvatar } from "@/components/shared/person-avatar";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useDetailOverview, useDetailPerson } from "./hooks";
import type { DetailOverview, DetailPerson, DetailPersonView } from "./detail-report-types";
import { RATER_LABEL } from "./types";
import { Delta, fmt } from "./detail-report-format";
import { MonthsTab, PeopleTab, SectionsTab, TeamTab } from "./detail-report-tables";
import { CARD_TITLE, Segmented } from "./detail-report-svg";
import { CompareTab } from "./detail-report-compare";
import { ExecTab } from "./detail-report-exec";
import { TrendCard } from "./detail-report-trend";
import { ExportDialog } from "./detail-report-export";
import { scopeName, scopeToDepartments, scopeToPositions } from "./detail-report-scope";
import { ReportFilterBar } from "./detail-report-filters";
import { AttentionPanel, FlagLimitsProvider, personReasons, ReliabilityChip, useFlagLimits } from "./detail-report-attention";
import { DEFAULT_FLAG_LIMITS, type FlagLimits } from "./detail-report-flags-rules";
import { ShareSummary } from "./detail-report-share";
import { talkText } from "./detail-report-share-rules";
import { monthKeyOf, pickRoundForRange, sliceHistory } from "./detail-report-rules";

const dateTh = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date(iso)) : "-";

const GRID = "var(--border)";
const TICK = { fontSize: 14, fill: "var(--muted-foreground)" };
const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius)",
  color: "var(--popover-foreground)",
  fontSize: "14px",
};
const BLUE = "var(--chart-1)";
const GREY = "#98a2b3";

function ChartCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <Card className="gap-2 p-4 print:break-inside-avoid">
      <div>
        <h3 className={CARD_TITLE}>{title}</h3>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </Card>
  );
}

/** "รายงานประเมิน" (was รายงานประเมินละเอียด): every score, who gave it and what they wrote, by person, by team and across months. HR only. */
export function DetailReportView() {
  const [roundId, setRoundId] = useState<string | null>(null);
  const q = useDetailOverview(roundId);
  const [tab, setTab] = useState<"overview" | "teams" | "people" | "compare">("overview");
  const [peopleView, setPeopleView] = useState<"table" | "months" | "sections" | "top">("table");
  const [pick, setPick] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [depts, setDepts] = useState<string[]>([]);
  const [poss, setPoss] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  /** The limits behind the "who to talk to" list: HR's to set; this page starts from the mock's values and does not save changes yet. */
  const [limits, setLimits] = useState<FlagLimits>(DEFAULT_FLAG_LIMITS);
  /** First month of the time range (a month key); null = from the first round there is. The last month is the chosen round's. */
  const [rangeStart, setRangeStart] = useState<number | null>(null);
  const data = q.data?.data;
  /** The picked person fills the page (the report stays mounted state-wise, so back returns to the same tab, filters and place). */
  const [full, setFull] = useState(false);
  const pushed = useRef(false);
  /** Opening the full page closes the side panel; without this its back-button hook would undo the page just opened with history.back(). */
  const skipSheetPop = useRef(false);
  const scrollBack = useRef(0);

  // The search, department and position filters of the person tables; the department and position filters also narrow the overview and team tabs (below).
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    const chosen = new Set(depts);
    const chosenPos = new Set(poss);
    return (data?.people ?? []).filter(
      (p) => (chosen.size === 0 || chosen.has(p.department)) && (chosenPos.size === 0 || chosenPos.has(p.position)) && (!s || `${p.name} ${p.code} ${p.department} ${p.position}`.toLowerCase().includes(s)),
    );
  }, [data?.people, search, depts, poss]);

  // A link to one person's full page (?round=…&person=…) opens it straight away; the browser's back button leaves it.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const round = sp.get("round");
    const person = sp.get("person");
    if (round && person) {
      setRoundId(round);
      setPick(person);
      setFull(true);
    }
    const onPop = () => {
      // Deep links open full page with pushed=false; Back to bare /appraisal/report must still leave PersonPage.
      if (!new URLSearchParams(window.location.search).get("person")) {
        pushed.current = false;
        setFull(false);
        setPick(null);
        requestAnimationFrame(() => window.scrollTo(0, scrollBack.current));
        return;
      }
      if (!pushed.current) return;
      pushed.current = false;
      setFull(false);
      setPick(null);
      requestAnimationFrame(() => window.scrollTo(0, scrollBack.current));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  if (q.isLoading) return <TableLoadingState rows={8} />;
  if (q.isError || !data) return <ErrorState error={q.error} onRetry={() => q.refetch()} title="โหลดรายงานไม่สำเร็จ" />;
  if (data.rounds.length === 0)
    return <EmptyState title="ยังไม่มีผลประเมินให้ดู" description="รายงานนี้ดึงจากรอบที่เปิดหรือปิดแล้วและคำนวณผลแล้ว ไปที่หน้ารอบประเมินแล้วกด คำนวณผล ก่อน" />;

  /** A person opens in a wide side panel, on whichever tab they were clicked; the panel's เปิดเต็มหน้า gives them the whole page. */
  const open = (id: string) => {
    setPick(id);
    setFull(false);
  };
  // ‹ คนก่อน / คนถัดไป › walk the people on screen (the department filter and search) by rank; someone opened from outside that
  // list (a team panel after the search changed) walks the whole round instead.
  const walkList = (filtered.some((p) => p.participantId === pick) ? filtered : data.people)
    .slice()
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "th"));
  const personUrl = (id: string) => `${window.location.pathname}?round=${encodeURIComponent(data.roundId ?? "")}&person=${encodeURIComponent(id)}`;
  const goFull = () => {
    if (!pick) return;
    skipSheetPop.current = true;
    scrollBack.current = window.scrollY;
    window.history.pushState(null, "", personUrl(pick));
    pushed.current = true;
    setFull(true);
    window.scrollTo(0, 0);
  };
  const leaveFull = () => {
    // Opened from inside the report: step back in history, which also restores the place (see the popstate handler above).
    if (pushed.current) {
      window.history.back();
      return;
    }
    // Opened from a shared link: there is no report page behind it, so show the report here.
    window.history.replaceState(null, "", window.location.pathname);
    setFull(false);
    setPick(null);
  };
  const stepTo = (id: string) => {
    setPick(id);
    if (full) {
      window.history.replaceState(null, "", personUrl(id));
      window.scrollTo(0, 0);
    }
  };

  if (full && pick) {
    const roundName = data.rounds.find((r) => r.id === data.roundId)?.name ?? "";
    return (
      <FlagLimitsProvider value={limits}>
        <PersonPage data={data} pick={pick} list={walkList} roundName={roundName} onStep={stepTo} onBack={leaveFull} />
      </FlagLimitsProvider>
    );
  }
  // The time range: its last month picks the round whose scores the page shows (the score card, the spread, the people lists); its
  // first month cuts the month-by-month parts (the chart, the by-month table, the export). The change against the round before still
  // reads the whole history.
  // A round where staff rate their manager is shown and compared only with rounds of its own kind (the server builds the history the
  // same way), so the calendar offers the months of the kind on screen.
  const kindOf = (r: { kind?: "down" | "up" }) => r.kind ?? "down";
  const kind = kindOf(data.rounds.find((r) => r.id === data.roundId) ?? {});
  const hasUp = data.rounds.some((r) => kindOf(r) === "up") && data.rounds.some((r) => kindOf(r) === "down");
  const historyLabel = new Map(data.history.rounds.map((r) => [r.id, r.label]));
  const roundKeys = data.rounds
    .filter((r) => kindOf(r) === kind)
    .map((r) => ({ id: r.id, key: monthKeyOf({ name: r.name, dateIso: r.dateIso }) ?? monthKeyOf({ label: historyLabel.get(r.id) }), dateIso: r.dateIso }));
  const historyKeys = data.history.rounds.map((r) => monthKeyOf({ name: r.name, label: r.label }));
  const endKey = roundKeys.find((r) => r.id === data.roundId)?.key ?? historyKeys[historyKeys.length - 1] ?? 0;
  const firstIn = rangeStart === null ? 0 : historyKeys.findIndex((k) => k !== null && k >= rangeStart);
  const fromIndex = Math.max(0, firstIn);
  // The history reaches back a fixed number of rounds; a range starting before it is cut, and the page says so.
  const firstHistoryKey = historyKeys.find((k): k is number => k !== null) ?? null;
  const clipped = rangeStart !== null && firstHistoryKey !== null && rangeStart < firstHistoryKey;
  /** Switch the scored round; clear dept filter so a missing department cannot blank the whole report. */
  const changeRound = (id: string, opts?: { clearRange?: boolean }) => {
    setRoundId(id);
    setPick(null);
    setDepts([]);
    if (opts?.clearRange !== false) setRangeStart(null);
  };
  const switchKind = (next: "down" | "up") => {
    if (next === kind) return;
    const latest = data.rounds.find((r) => kindOf(r) === next);
    if (!latest) return;
    changeRound(latest.id);
  };
  const startKey = historyKeys[fromIndex] ?? endKey;
  const scoped: DetailOverview = fromIndex > 0 ? { ...data, history: sliceHistory(data.history, fromIndex) } : data;
  // The overview and team tabs narrowed to the departments and positions picked (everything as it is when none is picked).
  const byDept = scopeToPositions(scopeToDepartments(data, depts), poss);
  const byDeptScoped: DetailOverview = fromIndex > 0 ? { ...byDept, history: sliceHistory(byDept.history, fromIndex) } : byDept;
  const group = scopeName(depts, poss) ?? "ทั้งบริษัท";
  const countBy = (pick: (p: DetailPerson) => string) => {
    const counts = new Map<string, number>();
    for (const p of data.people) {
      const k = pick(p);
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], "th")).map(([value, count]) => ({ value, label: value, count }));
  };
  const departments = countBy((p) => p.department);
  const positions = countBy((p) => p.position);

  return (
    <FlagLimitsProvider value={limits}>
    <div className="space-y-4">
      <ExportDialog key={`${data.roundId}-${fromIndex}-${depts.join("|")}-${poss.join("|")}`} data={scopeToPositions(scoped, poss)} startDepts={depts} open={exporting} onOpenChange={setExporting} />

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="gap-4">
        {/* One white bar with the tabs and the filters under them (mock-report-filters-v5.html). */}
        <div className="rounded-lg border border-border bg-card print:hidden">
        <TabsList variant="line" className="w-full max-w-full justify-start overflow-x-auto border-b border-border px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <TabsTrigger value="overview" className="flex-none px-5 text-base">ภาพรวม</TabsTrigger>
          <TabsTrigger value="teams" className="flex-none px-5 text-base">แผนก</TabsTrigger>
          <TabsTrigger value="people" className="flex-none px-5 text-base">รายคน</TabsTrigger>
          <TabsTrigger value="compare" className="flex-none px-5 text-base">เทียบ</TabsTrigger>
        </TabsList>
        <div className="px-4 pt-3 pb-3.5">
        {hasUp && (
          <div className="mb-2.5">
            <Segmented
              value={kind}
              onChange={switchKind}
              label="รอบที่ดู: หัวหน้าประเมินลูกน้อง หรือ ลูกน้องประเมินหัวหน้า"
              options={[
                { value: "down", label: "หัวหน้าประเมินลูกน้อง" },
                { value: "up", label: "ลูกน้องประเมินหัวหน้า" },
              ]}
            />
          </div>
        )}
        <ReportFilterBar
          calendar={{
            available: roundKeys.flatMap((r) => (r.key === null ? [] : [r.key])),
            value: { start: Math.min(startKey, endKey), end: endKey },
            onApply: ({ start, end }) => {
              const id = pickRoundForRange(roundKeys, start, end);
              if (id && id !== data.roundId) changeRound(id, { clearRange: false });
              setRangeStart(start);
            },
          }}
          departments={departments}
          depts={depts}
          onDepts={setDepts}
          positions={positions}
          poss={poss}
          onPoss={setPoss}
          search={search}
          onSearch={setSearch}
          showSearch={tab === "people"}
          shown={tab === "people" ? filtered.length : byDept.people.length}
          total={data.people.length}
          onExport={() => setExporting(true)}
          extra={
            <>
              <ShareSummary data={byDept} group={group} onPicture={() => setExporting(true)} />
              <Link href="/performance" className="inline-flex min-h-11 items-center rounded-md px-2.5 text-sm text-muted-foreground hover:text-primary md:min-h-9">
                ตาราง 9 ช่อง ›
              </Link>
            </>
          }
        />
        {clipped && (
          <p className="mt-1.5 text-sm text-muted-foreground" aria-live="polite">
            กราฟและตารางรายเดือนย้อนหลังได้ {data.history.rounds.length} รอบ จึงเริ่มที่ {data.history.rounds[0]?.label}
          </p>
        )}
        </div>
        </div>
        <TabsContent value="overview">
          <div className="space-y-4">
          <AttentionPanel data={byDept} onOpenPerson={open} onLimits={setLimits} />
          <ExecTab key={data.roundId} data={byDept} trendData={byDeptScoped} section="overview" onOpenPerson={open} group={group} />
          </div>
        </TabsContent>
        <TabsContent value="teams">
          <div className="space-y-4">
            <ExecTab key={data.roundId} data={byDept} trendData={byDeptScoped} section="teams" onOpenPerson={open} group={group} />
            <details className="rounded-sm border border-border bg-card p-3">
              <summary className="min-h-11 cursor-pointer text-sm font-medium md:min-h-0">ดูเป็นตาราง (เฉลี่ย ต่ำสุด สูงสุด เทียบ{group}) และส่งออก</summary>
              <div className="mt-3">
                <TeamTab data={byDept} group={group} onOpen={open} />
              </div>
            </details>
          </div>
        </TabsContent>
        <TabsContent value="people">
          <div className="space-y-4">
            <Segmented
              value={peopleView}
              onChange={setPeopleView}
              label="มุมมองรายคน"
              options={[
                { value: "table", label: "ตารางคะแนน" },
                { value: "months", label: "เทียบรายเดือน" },
                { value: "sections", label: "รายหมวดและความเห็น" },
                { value: "top", label: "10 อันดับ" },
              ]}
            />
            {peopleView === "table" && <PeopleTab data={data} people={filtered} onOpen={open} />}
            {peopleView === "months" && <MonthsTab data={scoped} people={filtered} onOpen={open} />}
            {peopleView === "sections" && <SectionsTab data={data} people={filtered} onOpen={open} />}
            {peopleView === "top" && <TopTen people={filtered} onOpen={open} />}
          </div>
        </TabsContent>
        <TabsContent value="compare">
          <CompareTab key={data.roundId} data={byDeptScoped} group={group} onOpenPerson={open} />
        </TabsContent>
      </Tabs>
      <p className="text-sm text-muted-foreground print:hidden">เห็นได้เฉพาะ HR ตัวเลขเป็นคะแนนที่คำนวณไว้แล้ว ไม่เปลี่ยนคะแนนของใคร ผู้ถูกประเมิน {data.people.length} คน ไม่รวมคนที่ออกจากระบบแล้ว</p>
      <PersonSheet data={data} pick={pick} list={walkList} onStep={stepTo} onFull={goFull} onClose={() => setPick(null)} skipPopRef={skipSheetPop} />
    </div>
    </FlagLimitsProvider>
  );
}

/* ─────────────────────────────── รายคน ─────────────────────────────── */

/**
 * The highest and the lowest ten of the people shown (the old สรุปผลประเมิน report "10 อันดับคะแนน"). People tied with the tenth
 * are not dropped but folded behind one button, so a round where 39 people got 100 still shows ten rows.
 */
function TopTen({ people, onOpen }: { people: DetailPerson[]; onOpen: (id: string) => void }) {
  const take = (list: DetailPerson[]) => {
    const cut = list[9]?.total;
    return cut === undefined ? list : list.filter((p, i) => i < 10 || p.total === cut);
  };
  const high = take([...people].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "th")));
  const low = take([...people].sort((a, b) => a.total - b.total || a.name.localeCompare(b.name, "th")));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <TopList title="คะแนนสูงสุด" rows={high} onOpen={onOpen} />
      <TopList title="คะแนนต่ำสุด" rows={low} onOpen={onOpen} />
    </div>
  );
}

function TopList({ title, rows: all, onOpen }: { title: string; rows: DetailPerson[]; onOpen: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const rows = expanded ? all : all.slice(0, 10);
  const hidden = all.length - rows.length;
  return (
    <Card className="gap-2 p-4">
      <h3 className={CARD_TITLE}>
        {title} <span className="text-sm font-normal text-muted-foreground">{rows.length} คน</span>
      </h3>
      <ol className="divide-y divide-border">
        {rows.map((p, i) => (
          <li key={p.participantId}>
            <button type="button" onClick={() => onOpen(p.participantId)} className="flex min-h-11 w-full items-center gap-3 py-2 text-left hover:bg-muted/50">
              <span className="w-6 shrink-0 text-right text-sm text-muted-foreground tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block leading-snug font-semibold text-primary">{p.name}</span>
                <span className="block text-sm text-muted-foreground">{p.department}</span>
              </span>
              <b className="tabular-nums">{fmt(p.total)}%</b>
              <span className="w-24 text-right text-sm">
                <Delta value={p.delta} />
              </span>
            </button>
          </li>
        ))}
        {rows.length === 0 && <li className="py-3 text-sm text-muted-foreground">ไม่มีคนที่ตรงกับตัวกรอง</li>}
      </ol>
      {all.length > 10 && (
        <Button type="button" variant="outline" className="h-auto min-h-11 self-start py-2 text-left whitespace-normal md:min-h-9" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          {expanded ? "ย่อรายชื่อ" : `ดูอีก ${hidden} คนที่ได้ ${fmt(all[9]!.total)}% เท่ากับอันดับ 10`}
        </Button>
      )}
    </Card>
  );
}

/** ‹ คนก่อน · คนที่ n จาก N · คนถัดไป ›, walking the people on screen by rank. */
function PrevNext({ list, pick, onStep, compact }: { list: DetailPerson[]; pick: string; onStep: (id: string) => void; compact?: boolean }) {
  const i = list.findIndex((p) => p.participantId === pick);
  if (i < 0 || list.length < 2) return null;
  const prev = list[i - 1];
  const next = list[i + 1];
  return (
    <div className="flex items-center gap-1.5 print:hidden">
      <Button type="button" variant="outline" size={compact ? "icon" : "default"} disabled={!prev} onClick={() => prev && onStep(prev.participantId)} aria-label={prev ? `คนก่อน: ${prev.name}` : "ไม่มีคนก่อน"}>
        <ChevronLeft className="size-4" aria-hidden="true" />
        {!compact && "คนก่อน"}
      </Button>
      <span className="px-1 text-sm whitespace-nowrap text-muted-foreground tabular-nums">
        คนที่ {i + 1} จาก {list.length}
      </span>
      <Button type="button" variant="outline" size={compact ? "icon" : "default"} disabled={!next} onClick={() => next && onStep(next.participantId)} aria-label={next ? `คนถัดไป: ${next.name}` : "ไม่มีคนถัดไป"}>
        {!compact && "คนถัดไป"}
        <ChevronRight className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}

/** Header card, loading and error states, and the body: the same in the side panel and on the full page. */
function PersonDetail({ data, picked }: { data: DetailOverview; picked: DetailPerson }) {
  const detail = useDetailPerson(data.roundId, picked.participantId);
  return (
    <div className="min-w-0 space-y-4">
      <PersonHeader p={picked} d={detail.data?.data} />
      {detail.isLoading && <TableLoadingState rows={5} />}
      {detail.isError && <ErrorState error={detail.error} onRetry={() => detail.refetch()} title="โหลดรายละเอียดไม่สำเร็จ" />}
      {detail.data && <PersonBody roundId={data.roundId as string} participantId={picked.participantId} d={detail.data.data} />}
    </div>
  );
}

/**
 * One person's whole sheet (who rated, the questions, the comments, history) in a wide side panel, about three quarters of the
 * screen, over the page they were opened from (owner's choice ข., 4 Dec 2026). ‹ › walk to the next person; เปิดเต็มหน้า gives
 * the same view the whole page, with its own link.
 */
function PersonSheet({
  data,
  pick,
  list,
  onStep,
  onFull,
  onClose,
  skipPopRef,
}: {
  data: DetailOverview;
  pick: string | null;
  list: DetailPerson[];
  onStep: (id: string) => void;
  onFull: () => void;
  onClose: () => void;
  skipPopRef: RefObject<boolean>;
}) {
  const picked = data.people.find((p) => p.participantId === pick) ?? null;
  return (
    <Sheet open={picked !== null} onOpenChange={(o) => !o && onClose()} skipPopRef={skipPopRef}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:w-[78vw] sm:max-w-[1100px]">
        <SheetHeader className="flex-row flex-wrap items-center gap-2 border-b border-border pr-14">
          <SheetTitle className="min-w-0 flex-1 text-lg leading-snug">{picked?.name ?? ""}</SheetTitle>
          <SheetDescription className="sr-only">คะแนน ผู้ประเมิน และความเห็นของคนที่เลือก</SheetDescription>
          {picked && <PrevNext list={list} pick={picked.participantId} onStep={onStep} compact />}
          <Button type="button" onClick={onFull} className="print:hidden">
            <Maximize2 className="size-4" aria-hidden="true" />
            เปิดเต็มหน้า
          </Button>
        </SheetHeader>
        {picked && (
          <div className="px-4 pb-6">
            <PersonDetail key={picked.participantId} data={data} picked={picked} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** The same person view on the whole page: back to the report (same tab, filters and place), the round, and ‹ › to walk on. */
function PersonPage({
  data,
  pick,
  list,
  roundName,
  onStep,
  onBack,
}: {
  data: DetailOverview;
  pick: string;
  list: DetailPerson[];
  roundName: string;
  onStep: (id: string) => void;
  onBack: () => void;
}) {
  const picked = data.people.find((p) => p.participantId === pick) ?? null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 print:hidden">
        <Button type="button" variant="outline" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          กลับไปรายงาน
        </Button>
        <span className="min-w-0 flex-1 text-sm text-muted-foreground">
          {roundName}
          {picked ? ` · ${picked.department}` : ""}
        </span>
        <PrevNext list={list} pick={pick} onStep={onStep} />
      </div>
      {picked ? (
        <PersonDetail key={picked.participantId} data={data} picked={picked} />
      ) : (
        <EmptyState title="ไม่พบคนนี้ในรอบที่เลือก" description="รอบอาจเปลี่ยนไปแล้ว กด กลับไปรายงาน แล้วเลือกคนจากรายงานอีกครั้ง" />
      )}
    </div>
  );
}

function PersonHeader({ p, d }: { p: DetailPerson; d?: DetailPersonView }) {
  const deptDiff = d && d.total !== null && d.deptAvg !== null ? Math.round((d.total - d.deptAvg) * 10) / 10 : null;
  const limits = useFlagLimits();
  const copyTalk = async () => {
    if (!d) return; // the history behind the reasons arrives with the person's detail
    const note = talkText({ name: p.name, score: p.total, prev: p.prev, raters: p.raters, reasons: personReasons(p, d?.history.me ?? [], limits) });
    try {
      await navigator.clipboard.writeText(note);
      toast.success("คัดลอกหัวข้อคุยแล้ว");
    } catch {
      toast.error("คัดลอกไม่ได้ ลองอีกครั้ง");
    }
  };
  return (
    <Card className="flex-row flex-wrap items-center gap-x-6 gap-y-3 p-4">
      <PersonAvatar name={p.name} gender={p.gender} seed={p.employeeId} src={p.avatarUrl} className="size-14" />
      <div className="min-w-[12rem] flex-1">
        <h2 className="text-lg leading-snug font-semibold">{p.name}</h2>
        <p className="text-sm text-muted-foreground">
          {p.code} · {p.position || "ไม่ระบุตำแหน่ง"} · {p.department}
        </p>
      </div>
      <Stat label="คะแนนรวม" value={`${fmt(p.total)}%`} />
      <Stat label="เกรด" value={p.grade ?? "ยังไม่ตั้งเกณฑ์"} small={!p.grade} />
      <Stat label={`เทียบแผนก${d?.deptAvg != null ? ` (${fmt(d.deptAvg)})` : ""}`} value={<Delta value={deptDiff} />} small />
      <Stat label="เทียบรอบก่อน" value={<Delta value={p.delta} />} small />
      <Stat label="อันดับ" value={`${p.rank} จาก ${d?.rankOf ?? "-"}`} small />
      <div className="flex w-full flex-wrap items-center gap-3 border-t border-border pt-3 print:hidden">
        <span className="text-sm text-muted-foreground">ความน่าเชื่อถือของคะแนน</span>
        <ReliabilityChip raters={p.raters} range={p.raterRange} />
        <span className="text-sm text-muted-foreground">ผู้ประเมิน {p.raters} คน{p.raterRange !== null ? ` ให้คะแนนห่างกัน ${fmt(p.raterRange)} จุด` : ""}</span>
        <Button variant="outline" className="ml-auto h-11 md:h-9" onClick={copyTalk} disabled={!d}>
          {d ? "คัดลอกหัวข้อคุย 1:1" : "กำลังโหลดข้อมูล…"}
        </Button>
      </div>
    </Card>
  );
}

function Stat({ label, value, small }: { label: string; value: React.ReactNode; small?: boolean }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn("leading-snug font-semibold tabular-nums", small ? "text-base" : "text-2xl")}>{value}</p>
    </div>
  );
}

function PersonBody({ roundId, participantId, d }: { roundId: string; participantId: string; d: DetailPersonView }) {
  // A missing average is left out, never drawn as 0: the department line shows only when every section has one, and a perspective
  // with no company mean has no grey bar.
  const deptComplete = d.sections.every((s) => s.dept !== null);
  const radar = d.sections.map((s) => ({ name: s.name, me: s.me, dept: s.dept }));
  const types = d.types.map((t) => ({
    name: RATER_LABEL[t.raterType],
    me: t.percent,
    company: d.companyTypes.find((c) => c.raterType === t.raterType)?.percent ?? null,
  }));
  const hasHistory = d.history.me.filter((v) => v !== null).length >= 2;

  return (
    <>
      {hasHistory && (
        <TrendCard
          title="คะแนนย้อนหลังเดือนต่อเดือน"
          labels={d.history.rounds.map((r) => r.label)}
          main={{ key: "me", name: d.name, values: d.history.me, color: "var(--trend-1)", endLabel: "คนนี้" }}
          compare={[
            { key: "team", name: "เฉลี่ยแผนก", values: d.history.dept, color: "var(--trend-team)", endLabel: "เฉลี่ยแผนก" },
            { key: "co", name: "เฉลี่ยทั้งบริษัท", values: d.history.company, color: "var(--trend-ref)", dash: "6 4", endLabel: "เฉลี่ยบริษัท" },
          ]}
        />
      )}
      <Card className="gap-3 p-4">
        <div>
          <h3 className="text-sm font-semibold">ใครประเมินใคร ให้คะแนนเท่าไร</h3>
          <p className="text-sm text-muted-foreground">
            คะแนนในตารางนี้เป็นค่าเฉลี่ยธรรมดาของแต่ละใบ (ยังไม่ถ่วงน้ำหนัก) ต่างจากคะแนนรวมด้านบนที่อาจถ่วงน้ำหนักตามสูตรรอบ กดชื่อของใบที่ส่งแล้วเพื่อดูคำตอบทั้งใบ
          </p>
        </div>
        <div className="relative overflow-x-auto rounded-lg border border-border">
          <Table className="min-w-[560px]">
            <TableHeader>
              <TableRow>
                <TableHead>ผู้ประเมิน</TableHead>
                <TableHead>มุมมอง</TableHead>
                <TableHead className="text-right">น้ำหนักในคะแนนรวม</TableHead>
                <TableHead className="text-right">คะแนนที่ให้ (%)</TableHead>
                <TableHead>ส่งเมื่อ</TableHead>
                <TableHead>สถานะ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.raters.map((r) => (
                <TableRow key={r.assignmentId}>
                  <TableCell>
                    {/* Only a sent sheet links out: it opens read only. An unsent one would open HR's fill-in-for-them form. */}
                    {r.status === "SUBMITTED" ? (
                      <Link href={`/appraisal/rounds/${roundId}/fill/${r.assignmentId}?from=report&person=${encodeURIComponent(participantId)}`} className="font-medium text-primary hover:underline">
                        {r.name}
                      </Link>
                    ) : (
                      <span className="font-medium">{r.name}</span>
                    )}
                  </TableCell>
                  <TableCell>{RATER_LABEL[r.raterType]}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.weightUsed === null ? "-" : `${fmt(r.weightUsed)}%`}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt(r.percent)}</TableCell>
                  <TableCell>{dateTh(r.submittedAt)}</TableCell>
                  <TableCell>
                    <StatusChip
                      tone={r.status === "SUBMITTED" ? "success" : r.status === "IN_PROGRESS" ? "info" : "warning"}
                      label={r.status === "SUBMITTED" ? "ส่งแล้ว" : r.status === "IN_PROGRESS" ? "กำลังทำ" : "ยังไม่เริ่ม"}
                    />
                  </TableCell>
                </TableRow>
              ))}
              {d.raters.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-muted-foreground">
                    รอบนี้ไม่มีใบประเมินในระบบ (คะแนนอาจนำเข้าจากระบบเดิม มีเฉพาะคะแนนรวม)
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {d.matrix.rows.length > 0 && d.matrix.columns.length > 0 && <MatrixCard d={d} />}

      <Card className="gap-3 p-4">
        <div>
          <h3 className="text-sm font-semibold">ความเห็นของผู้ประเมินทุกคน</h3>
          <p className="text-sm text-muted-foreground">แสดงชื่อผู้เขียนเฉพาะ HR พนักงานและหัวหน้าเห็นแบบไม่มีชื่อ</p>
        </div>
        {d.comments.length === 0 && !d.imported?.texts.length && <p className="text-sm text-muted-foreground">ยังไม่มีผู้ประเมินเขียนความเห็นในรอบนี้</p>}
        {d.comments.map((c) => (
          <div key={c.assignmentId} className="rounded-lg border border-border p-3">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span className="font-medium">{c.raterName}</span>
              <StatusChip tone="primary" dot={false} label={RATER_LABEL[c.raterType]} />
              {c.percent !== null && <span className="text-sm text-muted-foreground tabular-nums">ให้ {fmt(c.percent)}%</span>}
              <span className="ml-auto text-sm text-muted-foreground">{dateTh(c.submittedAt)}</span>
            </div>
            <ul className="space-y-1.5 text-sm">
              {c.texts.map((t, i) => (
                <li key={`t${i}`}>
                  <span className="text-sm text-muted-foreground">{t.question}</span>
                  <p className="whitespace-pre-wrap">{t.text}</p>
                </li>
              ))}
              {c.notes.map((t, i) => (
                <li key={`n${i}`}>
                  <span className="text-sm text-muted-foreground">
                    ตัวอย่างประกอบคะแนน {t.score} · {t.question}
                  </span>
                  <p className="whitespace-pre-wrap">{t.text}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {d.imported && d.imported.texts.length > 0 && (
          <div className="rounded-lg border border-border p-3">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <span className="font-medium">นำเข้าจากระบบเดิม</span>
              <StatusChip tone="neutral" dot={false} label={RATER_LABEL[d.imported.raterType as keyof typeof RATER_LABEL] ?? d.imported.raterType} />
              <span className="text-sm text-muted-foreground">ไม่ระบุผู้เขียน · ผู้ประเมิน {d.imported.raters} คน</span>
            </div>
            <ul className="space-y-1.5 text-sm">
              {d.imported.texts.map((t, i) => (
                <li key={i} className="whitespace-pre-wrap">
                  {t}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <details open className="rounded-sm border border-border bg-card p-3 print:hidden">
        <summary className="min-h-11 cursor-pointer text-sm font-medium md:min-h-0">ดูเป็นกราฟ (หมวด มุมมอง ย้อนหลัง)</summary>
        <div className="mt-3">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
            {radar.length >= 2 && (
            <ChartCard title="คะแนนแยกตามหมวด" hint={deptComplete ? "เทียบค่าเฉลี่ยของแผนกเดียวกัน (เส้นเทา)" : "ไม่มีค่าเฉลี่ยของแผนกให้เทียบครบทุกหมวด จึงแสดงเฉพาะคนนี้"}>
              {radar.length >= 3 ? (
                <div role="img" aria-label="กราฟใยแมงมุมคะแนนแยกตามหมวด" className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radar} outerRadius="72%">
                      <PolarGrid stroke={GRID} />
                      <PolarAngleAxis dataKey="name" tick={TICK} />
                      <Radar name="คนนี้" dataKey="me" stroke={BLUE} fill={BLUE} fillOpacity={0.18} strokeWidth={2} />
                      {deptComplete && <Radar name="ค่าเฉลี่ยแผนก" dataKey="dept" stroke={GREY} fill="none" strokeDasharray="4 3" strokeWidth={1.5} />}
                      <Tooltip contentStyle={tooltipStyle} formatter={(v) => `${fmt(Number(v))}%`} />
                      <Legend wrapperStyle={{ fontSize: 14 }} />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <SectionBars rows={d.sections} />
              )}
            </ChartCard>
            )}
            <ChartCard title="คะแนนแยกตามมุมมอง" hint="ผู้ประเมินแต่ละกลุ่มให้กี่เปอร์เซ็นต์ เทียบค่าเฉลี่ยทั้งรอบ">
              {types.length ? (
                <div role="img" aria-label="กราฟแท่งคะแนนแยกตามมุมมอง" className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={types} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid stroke={GRID} vertical={false} />
                      <XAxis dataKey="name" tick={TICK} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={TICK} tickLine={false} axisLine={false} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v) => (v == null ? "-" : `${fmt(Number(v))}%`)} />
                      <Legend wrapperStyle={{ fontSize: 14 }} />
                      <Bar dataKey="me" name="คนนี้" fill={BLUE} radius={[3, 3, 0, 0]} maxBarSize={48} />
                      <Bar dataKey="company" name="ค่าเฉลี่ยทั้งรอบ" fill="#c3cad4" radius={[3, 3, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="py-10 text-center text-sm text-muted-foreground">รอบนี้ไม่มีคะแนนแยกตามมุมมอง</p>
              )}
            </ChartCard>
          </div>

        </div>
      </details>
    </>
  );
}

function SectionBars({ rows }: { rows: DetailPersonView["sections"] }) {
  if (rows.length === 0) return <p className="py-10 text-center text-sm text-muted-foreground">รอบนี้ไม่มีคะแนนแยกตามหมวด</p>;
  return (
    <ul className="space-y-3 py-2">
      {rows.map((s) => (
        <li key={s.name} className="text-sm">
          <div className="flex justify-between">
            <span>{s.name}</span>
            <span className="tabular-nums">
              {fmt(s.me)}%{s.dept !== null && <span className="text-muted-foreground"> · แผนก {fmt(s.dept)}%</span>}
            </span>
          </div>
          <div className="relative mt-1 h-3 rounded-sm bg-muted">
            <div className="h-full rounded-sm bg-primary" style={{ width: `${s.me}%` }} />
            {s.dept !== null && <div className="absolute top-[-3px] h-[18px] w-0.5 bg-muted-foreground" style={{ left: `${s.dept}%` }} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** One column per rater, one row per rating question; the shade deepens with the score. */
function MatrixCard({ d }: { d: DetailPersonView }) {
  const max = d.ratingMax;
  const shade = (v: number | null) => (v === null ? undefined : `color-mix(in srgb, var(--primary) ${Math.round((v / max) * 70)}%, transparent)`);
  return (
    <Card className="gap-3 p-4">
      <div>
        <h3 className="text-sm font-semibold">คะแนนรายข้อ แยกตามผู้ประเมิน</h3>
        <p className="text-sm text-muted-foreground">เต็ม {max} คะแนน สีเข้มขึ้นเมื่อคะแนนสูง ช่องว่างคือผู้ประเมินคนนั้นไม่ได้ตอบข้อนี้</p>
      </div>
      <div className="relative overflow-x-auto rounded-lg border border-border">
        <Table className="min-w-[560px]">
          <TableHeader>
            <TableRow>
              <TableHead>ข้อ</TableHead>
              {d.matrix.columns.map((c) => (
                <TableHead key={c.assignmentId} className="text-center">
                  <span className="block leading-snug">{c.label}</span>
                  <span className="block text-sm font-normal text-muted-foreground">{RATER_LABEL[c.raterType]}</span>
                </TableHead>
              ))}
              <TableHead className="text-center">เฉลี่ย</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.matrix.rows.map((r) => (
              <TableRow key={r.questionId}>
                <TableCell>
                  <span className="block leading-snug">{r.text}</span>
                  {r.section !== "ทั่วไป" && <span className="block text-sm text-muted-foreground">{r.section}</span>}
                </TableCell>
                {r.scores.map((v, i) => (
                  <TableCell key={i} className="text-center font-semibold tabular-nums" style={{ background: shade(v) }}>
                    {v ?? ""}
                  </TableCell>
                ))}
                <TableCell className="text-center font-semibold tabular-nums">{fmt(r.avg)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}
