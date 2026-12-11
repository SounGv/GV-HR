"use client";

import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";

import { Card } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { Dumbbell } from "./detail-report-dumbbell";
import { MonthlyCharts } from "./detail-report-monthly";
import { DistributionGrouped, HealthCard, HeroCard } from "./detail-report-overview";
import { CARD_TITLE, ColumnChart, Segmented, toneFill } from "./detail-report-svg";
import { Delta, fmt } from "./detail-report-tables";
import type { DetailOverview, DetailPerson } from "./detail-report-types";
import { bandOf, bestMovers, execHeadline, execTeams, teamNeedsLook, watchPeople, type BandTone, type ExecTeam } from "./exec-summary-rules";

/**
 * The overview and team tabs of the detailed report, for management (mock-appraisal-report-v2.html). "overview": the company score as
 * one card, how people are spread over the score ranges, the month-by-month chart and the two-round comparison, and who to talk to
 * first. "teams": a score per department, as rows or columns. Everything is read from the same data as the other tabs; no score is
 * recalculated. Every number, row and column opens its detail in a side sheet.
 */

const TONE_TEXT: Record<BandTone, string> = { good: "ดี", ok: "ปกติ", watch: "ควรดู" };
const TONE_CHIP: Record<BandTone, string> = {
  good: "border-band-good-border bg-band-good-bg text-band-good-fg",
  ok: "border-band-ok-border bg-band-ok-bg text-band-ok-fg",
  watch: "border-band-watch-border bg-band-watch-bg text-band-watch-fg",
};

function ToneChip({ tone, drop }: { tone: BandTone; drop?: boolean }) {
  const text = drop ? (tone === "watch" ? "ลดลงมาก" : `${TONE_TEXT[tone]} แต่ลดลงมาก`) : TONE_TEXT[tone];
  // Same marks as the overview zone words (✓ ดี · ! ควรดู); drop-only rows keep !.
  const mark = tone === "good" ? "✓" : tone === "watch" || drop ? "!" : "";
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", TONE_CHIP[drop && tone !== "watch" ? "ok" : tone])}>{mark && <span aria-hidden="true">{mark}</span>}{text}</span>;
}

type Sheeted =
  | { kind: "low" }
  | { kind: "watch" }
  | { kind: "full" }
  | { kind: "small" }
  | { kind: "attn" }
  | { kind: "team"; department: string };

export function ExecTab({
  data,
  trendData,
  section,
  onOpenPerson,
  group = "ทั้งบริษัท",
}: {
  data: DetailOverview;
  /** The same report with the history cut to the chosen time range, for the month-by-month chart. */
  trendData: DetailOverview;
  section: "overview" | "teams";
  onOpenPerson: (participantId: string) => void;
  /** What the whole group is called: ทั้งบริษัท, or the departments the filter is set to. */
  group?: string;
}) {
  const [view, setView] = useState<Sheeted | null>(null);
  const [teamMode, setTeamMode] = useState<"rows" | "cols">("rows");
  const h = data.history;
  const head = useMemo(() => execHeadline(data.people, data.progress, h.company), [data.people, data.progress, h.company]);
  const { shown, small } = useMemo(() => execTeams(data.teams), [data.teams]);
  const attn = shown.filter(teamNeedsLook);
  const watch = useMemo(() => watchPeople(data.people), [data.people]);
  const best = useMemo(() => bestMovers(data.people), [data.people]);
  const low = data.people.filter((p) => p.total < 80).sort((a, b) => a.total - b.total);
  const full = data.people.filter((p) => p.total === 100);
  const smallPeople = data.people.filter((p) => small.some((t) => t.department === p.department));

  if (data.people.length === 0) {
    return <Card className="p-4 text-sm text-muted-foreground">{group === "ทั้งบริษัท" ? "รอบนี้ยังไม่มีคนที่คำนวณผลแล้ว" : "ไม่มีคนที่ตรงกับตัวกรองในรอบนี้ ลองเอาแผนกหรือตำแหน่งที่เลือกออก"}</Card>;
  }

  const openTeam = (department: string) => setView({ kind: "team", department });

  return (
    <div className="space-y-4">
      {section === "overview" && (
        <>
          {/* The score and how the people spread over it side by side on a wide screen, so the first screen shows both. */}
          <div className="grid gap-4 lg:grid-cols-2">
            <HeroCard data={data} head={head} teamsToLook={attn.length} onOpen={(kind) => setView({ kind })} group={group} />
            <DistributionGrouped data={data} />
          </div>
          <HealthCard data={data} />
          <MonthlyCharts data={trendData} group={group} />
        </>
      )}

      {section === "teams" && (
      <Card className="gap-3 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={CARD_TITLE}>แต่ละแผนกเป็นอย่างไร <span className="ml-1 text-sm font-normal text-muted-foreground">เรียงจากควรดูก่อน กดเพื่อดูรายคน</span></h3>
          <Segmented value={teamMode} onChange={setTeamMode} label="รูปแบบแสดงแผนก" options={[{ value: "rows", label: "แถว" }, { value: "cols", label: "แท่งแนวตั้ง" }]} />
        </div>
        {teamMode === "rows" ? (
          <ul className="divide-y divide-border">
            {shown.map((t) => (
              <TeamRow key={t.department} t={t} companyAvg={head.avg} onClick={() => openTeam(t.department)} />
            ))}
            {small.length > 0 && (
              <li>
                <button type="button" onClick={() => setView({ kind: "small" })} className="flex min-h-11 w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-muted/50">
                  <span className="min-w-0 flex-1">
                    <b className="block leading-snug">แผนกเล็ก (ไม่ถึง 3 คน)</b>
                    <span className="text-xs text-muted-foreground">{smallPeople.length} คน รวม {small.length} แผนก ไม่แสดงคะแนนแผนก</span>
                  </span>
                  <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">ดูรายคน</span>
                  <ChevronRight className="size-4 text-primary" aria-hidden="true" />
                </button>
              </li>
            )}
          </ul>
        ) : (
          <TeamColumns teams={shown} companyAvg={head.avg} onPick={openTeam} refLabel={`เฉลี่ย${group}`} />
        )}
        <p className="text-sm text-muted-foreground">
          แถบคะแนนรวม: ดี = ≥90 · ปกติ = 80–89 · ควรดู = ต่ำกว่า 80 (คนละอย่างกับชื่อระดับในใบให้คะแนน) · “ลดลงมาก” = ลดตั้งแต่ 5 จุด · เส้นหรือขีดสีดำ = ค่าเฉลี่ย{group} · แผนกที่มีไม่ถึง 3 คนไม่แสดงคะแนนรวม · ▲▼ = เปลี่ยนจากรอบก่อน (หน่วยเป็นจุดเปอร์เซ็นต์)
        </p>
      </Card>
      )}

      {section === "overview" && (
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card className="gap-2 p-4 md:p-5">
          <h3 className={CARD_TITLE}>ควรคุยก่อน <span className="ml-1 rounded-full border border-band-watch-border bg-band-watch-bg px-2 align-middle text-sm font-semibold text-band-watch-fg">{watch.length} คน</span></h3>
          <PeopleTable people={watch.slice(0, 5)} onOpen={onOpenPerson} showTeam />
          {watch.length > 5 && (
            <button type="button" className="min-h-11 text-left text-sm font-medium text-primary" onClick={() => setView({ kind: "watch" })}>
              ดูทั้งหมด {watch.length} คน
            </button>
          )}
          {watch.length === 0 && <p className="text-sm text-muted-foreground">ไม่มีใครต่ำกว่า 80 หรือลดลงมากในรอบนี้</p>}
          <p className="text-sm text-muted-foreground">คะแนนต่ำกว่า 80 หรือลดลงตั้งแต่ 10 ขึ้นไป เห็นเฉพาะ HR</p>
        </Card>
        <Card className="gap-2 p-4 md:p-5">
          <h3 className={CARD_TITLE}>ดีขึ้นมากสุด <span className="ml-1 rounded-full border border-success/30 bg-success-muted px-2 align-middle text-sm text-success">{best.length} คน</span></h3>
          <PeopleTable people={best} onOpen={onOpenPerson} showTeam={false} />
          {best.length === 0 && <p className="text-sm text-muted-foreground">ยังไม่มีใครที่คะแนนเพิ่มขึ้นจากรอบก่อน</p>}
        </Card>
      </div>
      )}

      <ExecSheet view={view} onClose={() => setView(null)} data={data} onOpenPerson={(id) => { setView(null); onOpenPerson(id); }} onTeam={openTeam} lists={{ low, watch, full, smallPeople, attn }} />
    </div>
  );
}

function TeamRow({ t, companyAvg, onClick }: { t: ExecTeam; companyAvg: number | null; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="grid min-h-11 w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-1 py-2.5 text-left hover:bg-muted/50 md:grid-cols-[11rem_1fr_4rem_7rem_9rem_1rem]">
        <span className="min-w-0">
          <b className="block leading-snug">{t.department}</b>
          <span className="text-xs text-muted-foreground">{t.count} คน</span>
        </span>
        <span className="relative order-last col-span-2 h-4 rounded-full bg-muted md:order-none md:col-span-1" aria-hidden="true">
          <span className="block h-full rounded-full" style={{ width: `${Math.min(100, t.avg)}%`, background: toneFill(t.avg) }} />
          {companyAvg !== null && <i className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-foreground" style={{ left: `${companyAvg}%` }} />}
        </span>
        <b className="text-right text-lg tabular-nums">{fmt(t.avg)}%</b>
        <span className="text-sm"><Delta value={t.delta} /></span>
        <span className="justify-self-end md:justify-self-start"><ToneChip tone={t.tone} drop={t.bigDrop} /></span>
        <ChevronRight className="hidden size-4 text-primary md:block" aria-hidden="true" />
      </button>
    </li>
  );
}

function TeamColumns({ teams, companyAvg, onPick, refLabel = "เฉลี่ยบริษัท" }: { teams: ExecTeam[]; companyAvg: number | null; onPick: (department: string) => void; refLabel?: string }) {
  return (
    <div>
      <ColumnChart
        values={teams.map((t) => t.avg)}
        labels={teams.map((t) => t.department.replace(/^แผนก/, ""))}
        onPick={(i) => onPick(teams[i]!.department)}
        label={`คะแนนเฉลี่ยแต่ละแผนกแบบแท่งแนวตั้ง: ${teams.map((t) => `${t.department} ${fmt(t.avg)}`).join(", ")}`}
        height={300}
        deltas={teams.map((t) => t.delta)}
        refValue={companyAvg}
        refLabel={refLabel}
        byBand
      />
    </div>
  );
}

function PeopleTable({ people, onOpen, showTeam }: { people: DetailPerson[]; onOpen: (id: string) => void; showTeam: boolean }) {
  if (people.length === 0) return null;
  return (
    <ul className="divide-y divide-border">
      {people.map((p) => (
        <li key={p.participantId}>
          <button type="button" onClick={() => onOpen(p.participantId)} className="flex min-h-11 w-full items-center gap-3 px-1 py-2 text-left hover:bg-muted/50">
            <span className="min-w-0 flex-1">
              <span className="block leading-snug font-semibold text-primary">{p.name}</span>
              {showTeam && <span className="block text-xs text-muted-foreground">{p.department}</span>}
              {!showTeam && <span className="block text-xs text-muted-foreground">{p.department}</span>}
            </span>
            <b className="tabular-nums">{fmt(p.total)}%</b>
            <span className="w-24 text-right text-sm"><Delta value={p.delta} /></span>
          </button>
        </li>
      ))}
    </ul>
  );
}

interface Lists {
  low: DetailPerson[];
  watch: DetailPerson[];
  full: DetailPerson[];
  smallPeople: DetailPerson[];
  attn: ExecTeam[];
}

function ExecSheet({ view, onClose, data, onOpenPerson, onTeam, lists }: { view: Sheeted | null; onClose: () => void; data: DetailOverview; onOpenPerson: (id: string) => void; onTeam: (department: string) => void; lists: Lists }) {
  const h = data.history;
  const labels = h.rounds.map((r) => r.label);
  const team = view?.kind === "team" ? data.teams.find((t) => t.department === view.department) : undefined;
  const teamPeople = view?.kind === "team" ? data.people.filter((p) => p.department === view.department).sort((a, b) => a.total - b.total) : [];
  const series = view?.kind === "team" ? (h.teams.find((t) => t.department === view.department)?.values ?? []) : [];

  let title = "";
  let body: React.ReactNode = null;
  if (view?.kind === "low") {
    title = `คนที่คะแนนต่ำกว่า 80 (${lists.low.length} คน)`;
    body = <PersonList people={lists.low} onOpen={onOpenPerson} />;
  } else if (view?.kind === "watch") {
    title = `ควรคุยก่อน (${lists.watch.length} คน)`;
    body = (
      <>
        <p className="mb-2 text-sm text-muted-foreground">คะแนนต่ำกว่า 80 หรือลดลงตั้งแต่ 10 จุดขึ้นไป</p>
        <PersonList people={lists.watch} onOpen={onOpenPerson} />
      </>
    );
  } else if (view?.kind === "full") {
    title = `ได้คะแนนเต็ม 100 (${lists.full.length} คน)`;
    body = <PersonList people={lists.full} onOpen={onOpenPerson} />;
  } else if (view?.kind === "small") {
    title = "แผนกเล็ก (ไม่ถึง 3 คน)";
    body = (
      <>
        <p className="mb-2 text-sm text-muted-foreground">ไม่แสดงคะแนนรวมของแผนก แต่กดดูรายคนได้</p>
        <PersonList people={lists.smallPeople} onOpen={onOpenPerson} />
      </>
    );
  } else if (view?.kind === "attn") {
    title = `แผนกที่ควรดู (${lists.attn.length} แผนก)`;
    body = (
      <ul className="divide-y divide-border">
        {lists.attn.map((t) => (
          <li key={t.department}>
            <button type="button" onClick={() => onTeam(t.department)} className="flex min-h-11 w-full items-center gap-3 py-2 text-left hover:bg-muted/50">
              <span className="min-w-0 flex-1 font-semibold text-primary">{t.department}</span>
              <b className="tabular-nums">{fmt(t.avg)}%</b>
              <span className="w-24 text-right text-sm"><Delta value={t.delta} /></span>
            </button>
          </li>
        ))}
        {lists.attn.length === 0 && <li className="py-3 text-sm text-muted-foreground">ไม่มีแผนกที่ต่ำกว่า 80 หรือลดลงมากในรอบนี้</li>}
      </ul>
    );
  } else if (view?.kind === "team") {
    title = view.department;
    const prevAvg = team?.prevAvg ?? null;
    const t = team ? bandOf(team.avg) : "ok";
    body = (
      <>
        {team && (
          <>
            <p className="text-3xl font-bold tabular-nums">{team.count >= 3 ? `${fmt(team.avg)}%` : "ไม่แสดงคะแนนแผนก"}</p>
            {team.count >= 3 && (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <Delta value={team.delta} /> จากรอบก่อน{prevAvg !== null ? ` (${fmt(prevAvg)}%)` : ""} <ToneChip tone={t} />
              </p>
            )}
            <div className="my-3 grid grid-cols-3 gap-2 text-center">
              <Mini label="ผู้ถูกประเมิน" value={`${team.count} คน`} />
              <Mini label="ต่ำกว่า 80" value={`${team.scores.filter((s) => s < 80).length} คน`} />
              <Mini label="เต็ม 100" value={`${team.scores.filter((s) => s === 100).length} คน`} />
            </div>
          </>
        )}
        {team && team.count >= 3 && series.some((v) => v !== null) && (
          <>
            <h4 className="mb-1 text-sm font-semibold">คะแนนแผนกรายรอบ</h4>
            <ColumnChart values={series} labels={labels} label={`คะแนนแผนกรายรอบ ${view.department}`} height={240} />
          </>
        )}
        <h4 className="mt-3 mb-1 text-sm font-semibold">เทียบรายคน รอบก่อนกับรอบนี้</h4>
        <Dumbbell
          minCount={0}
          labelA="รอบก่อน"
          labelB="รอบนี้"
          rows={teamPeople.map((p) => ({ name: p.name.replace(/\s*\(.*\)$/, ""), count: 1, sub: p.prev === null ? "ไม่มีรอบก่อน" : "", a: p.prev, b: p.total, onPick: () => onOpenPerson(p.participantId) }))}
        />
        <p className="mb-2 text-xs text-muted-foreground">กดชื่อเพื่อดูรายละเอียดรายคน</p>
        <h4 className="mt-3 mb-1 text-sm font-semibold">รายคน</h4>
        <PersonList people={teamPeople} onOpen={onOpenPerson} />
      </>
    );
  }

  return (
    <Sheet open={view !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className="sr-only">รายละเอียดของรายการที่เลือก</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">{body}</div>
      </SheetContent>
    </Sheet>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border px-2 py-1.5">
      <span className="block text-xs text-muted-foreground">{label}</span>
      <b className="tabular-nums">{value}</b>
    </div>
  );
}

function PersonList({ people, onOpen }: { people: DetailPerson[]; onOpen: (id: string) => void }) {
  if (people.length === 0) return <p className="text-sm text-muted-foreground">ไม่มีรายการ</p>;
  return (
    <ul className="divide-y divide-border">
      {people.map((p) => (
        <li key={p.participantId}>
          <button type="button" onClick={() => onOpen(p.participantId)} className="flex min-h-11 w-full items-center gap-3 py-2 text-left hover:bg-muted/50">
            <span className="min-w-0 flex-1">
              <span className="block leading-snug font-semibold text-primary">{p.name}</span>
              <span className="block text-xs text-muted-foreground">{p.department}</span>
            </span>
            <b className="tabular-nums">{fmt(p.total)}%</b>
            <span className="w-24 text-right text-sm"><Delta value={p.delta} /></span>
          </button>
        </li>
      ))}
    </ul>
  );
}
