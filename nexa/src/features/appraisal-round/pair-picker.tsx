"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Info, TriangleAlert, X } from "lucide-react";

import { PersonAvatar } from "@/components/shared/person-avatar";
import { Spinner } from "@/components/shared/spinner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useCandidates } from "./hooks";
import {
  MAX_LOAD,
  RATER_TYPES,
  pairKey,
  raterLoads,
  rowPairs,
  workloadAfter,
  type Match,
  type RaterType,
} from "./rules";
import { RATER_LABEL, type RoundDetail } from "./types";

/** Who the picker is for: pick raters for one person ("raters"), or pick the people one rater has to rate ("ratees"). */
export type PickerSubject = { id: string; name: string; direction: "raters" | "ratees" };

const squash = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** Pairs the round already has, so the list can show them ticked and locked. */
function pairKeys(round: RoundDetail): Set<string> {
  return new Set(rowPairs(round.matching.rows).map(pairKey));
}

function pairFor(subject: PickerSubject, otherId: string, type: RaterType): Match {
  if (type === "SELF") return { participantId: subject.id, raterId: subject.id, raterType: "SELF" };
  return subject.direction === "raters"
    ? { participantId: subject.id, raterId: otherId, raterType: type }
    : { participantId: otherId, raterId: subject.id, raterType: type };
}

/**
 * The multi-select picker: tick many people, one save for the whole batch. Used in two places: "เพิ่มผู้ประเมิน" for one person
 * and "เพิ่มคนให้ประเมิน" in the by-rater view. Warnings (workload over MAX_LOAD) inform HR and never block the save.
 */
export function PairPickerBody({
  round,
  subject,
  busy,
  onAdd,
  onClose,
}: {
  round: RoundDetail;
  subject: PickerSubject;
  busy: boolean;
  onAdd: (pairs: Match[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const cands = useCandidates();
  const all = useMemo(() => cands.data?.data ?? [], [cands.data]);
  const enabled = useMemo(() => new Set<RaterType>(round.raterTypes), [round.raterTypes]);
  const [type, setType] = useState<RaterType>(
    enabled.has("MANAGER") ? "MANAGER" : (round.raterTypes[0] ?? "MANAGER"),
  );
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const last = useRef<number | null>(null); // the row last ticked, for Shift ranges; never drawn
  const [saving, setSaving] = useState(false);

  const inRound = useMemo(() => new Set(round.participantIds), [round.participantIds]);
  const have = useMemo(() => pairKeys(round), [round]);
  const loads = useMemo(() => raterLoads(round.matching.rows), [round.matching.rows]);

  // Who can be offered. SELF: only the person. Otherwise everyone but the person; when picking people to rate, only those in the round.
  const { pool, outside } = useMemo(() => {
    // SELF is only meaningful for someone who is rated in this round; the server drops it otherwise.
    if (type === "SELF") {
      const self = all.filter(
        (c) => c.id === subject.id && (subject.direction === "raters" || inRound.has(c.id)),
      );
      return { pool: self, outside: 0 };
    }
    const others = all.filter((c) => c.id !== subject.id);
    if (subject.direction === "raters") return { pool: others, outside: 0 };
    const inside = others.filter((c) => inRound.has(c.id));
    return { pool: inside, outside: others.length - inside.length };
  }, [all, type, subject, inRound]);

  // Who already has a pair with the subject under the chosen type (worked out once per list, not once per row).
  const takenIds = useMemo(
    () => new Set(pool.filter((c) => have.has(pairKey(pairFor(subject, c.id, type)))).map((c) => c.id)),
    [pool, have, subject, type],
  );

  // Per department headcount for the dropdown, and one search string per person, both built once per list.
  const { departments, deptCount } = useMemo(() => {
    const count = new Map<string, number>();
    for (const c of pool) if (c.department) count.set(c.department, (count.get(c.department) ?? 0) + 1);
    return { departments: [...count.keys()].sort((a, b) => a.localeCompare(b, "th")), deptCount: count };
  }, [pool]);
  const haystack = useMemo(
    () => new Map(pool.map((c) => [c.id, squash(`${c.name} ${c.code} ${c.department}`)] as const)),
    [pool],
  );
  // A department chosen earlier may not exist in the new pool (for example after switching to SELF): then it counts as "all".
  const activeDept = departments.includes(dept) ? dept : "";
  const shown = useMemo(() => {
    const term = squash(q);
    return pool.filter(
      (c) =>
        (!activeDept || c.department === activeDept) &&
        (!term || haystack.get(c.id)?.includes(term)),
    );
  }, [pool, q, activeDept, haystack]);

  // The Shift-range anchor is a row number, so it means nothing once the list behind it changes.
  useEffect(() => {
    last.current = null;
  }, [q, activeDept, type]);

  // What is really picked: only people still on offer and not already paired (switching the type can lock some).
  const picked = useMemo(
    () => pool.filter((c) => sel.has(c.id) && !takenIds.has(c.id)),
    [pool, sel, takenIds],
  );
  const pairs = useMemo(
    () => picked.map((c) => pairFor(subject, c.id, type)),
    [picked, subject, type],
  );
  const nameOf = useMemo(
    () =>
      new Map([...all.map((c) => [c.id, c.name] as const), [subject.id, subject.name] as const]),
    [all, subject],
  );
  const over = useMemo(
    () => workloadAfter(round.matching.rows, pairs).filter((w) => w.over),
    [round.matching.rows, pairs],
  );

  const selectable = useMemo(() => shown.filter((c) => !takenIds.has(c.id)), [shown, takenIds]);
  const allShownOn = selectable.length > 0 && selectable.every((c) => sel.has(c.id));

  // Updates read the newest selection, so two quick ticks in a row both count.
  function setMany(ids: string[], on: boolean) {
    setSel((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function toggle(index: number, on: boolean, range: boolean) {
    const [from, to] =
      range && last.current !== null
        ? [Math.min(last.current, index), Math.max(last.current, index)]
        : [index, index];
    setMany(
      shown
        .slice(from, to + 1)
        .filter((c) => !takenIds.has(c.id))
        .map((c) => c.id),
      on,
    );
    last.current = index;
  }

  function toggleAllShown() {
    setMany(
      selectable.map((c) => c.id),
      !allShownOn,
    );
  }

  async function submit() {
    setSaving(true);
    try {
      if (await onAdd(pairs)) onClose();
    } finally {
      setSaving(false);
    }
  }

  const forRaters = subject.direction === "raters";
  const meaning =
    type === "SELF"
      ? `${subject.name} ประเมินตนเอง`
      : forRaters
        ? `คนที่เลือกจะประเมิน ${subject.name} ในฐานะ${RATER_LABEL[type]}`
        : `${subject.name} จะประเมินคนที่เลือกในฐานะ${RATER_LABEL[type]}`;
  const lockedWord = forRaters ? "เป็นผู้ประเมินอยู่แล้ว" : "ประเมินคนนี้อยู่แล้ว";
  const unusable = busy || saving;

  if (cands.isPending) {
    return (
      <p className="text-muted-foreground flex items-center gap-2 py-8 text-sm" role="status">
        <Spinner /> กำลังโหลดรายชื่อพนักงาน
      </p>
    );
  }
  if (cands.isError) {
    return (
      <div className="space-y-3 py-6" role="alert">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <TriangleAlert className="size-4" aria-hidden="true" /> โหลดรายชื่อพนักงานไม่สำเร็จ
        </p>
        <p className="text-muted-foreground text-sm">
          ตรวจสัญญาณอินเทอร์เน็ต แล้วกด ลองใหม่ ถ้ายังไม่ได้ แจ้ง HR
        </p>
        <Button variant="outline" className="h-11 md:h-9" onClick={() => cands.refetch()}>
          ลองใหม่
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <div>
            <label htmlFor="pk-q" className="text-sm font-semibold">
              ค้นหาชื่อ ชื่อเล่น หรือแผนก
            </label>
            <Input
              id="pk-q"
              type="search"
              autoComplete="off"
              className="mt-1 h-11 text-base md:h-10"
              placeholder="เช่น วิภา หรือ ฟ้า"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="pk-d" className="text-sm font-semibold">
              ฝ่าย
            </label>
            <select
              id="pk-d"
              value={activeDept}
              onChange={(e) => setDept(e.target.value)}
              className="border-input bg-background mt-1 h-11 w-full rounded-md border px-2 text-base md:h-10"
            >
              <option value="">ทุกฝ่าย</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d} ({deptCount.get(d) ?? 0})
                </option>
              ))}
            </select>
          </div>
        </div>

        <fieldset>
          <legend className="text-sm font-semibold">
            ประเภทผู้ประเมิน{" "}
            <span className="text-muted-foreground font-normal">
              (รอบนี้เปิดให้ {round.raterTypes.length} ประเภท)
            </span>
          </legend>
          <div
            role="radiogroup"
            aria-label="ประเภทผู้ประเมิน"
            className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4"
          >
            {ORDER.map((t) => {
              const on = enabled.has(t);
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={type === t}
                  disabled={!on}
                  onClick={() => setType(t)}
                  className={cn(
                    "flex min-h-11 flex-col items-center justify-center rounded-lg border px-2 py-1 text-center text-sm",
                    !on && "bg-muted text-muted-foreground cursor-not-allowed border-dashed",
                    on && type === t && "border-primary bg-accent font-bold",
                    on && type !== t && "border-border bg-card hover:bg-muted",
                  )}
                >
                  <span className="inline-flex items-center gap-1">
                    {on && type === t && (
                      <Check className="text-primary size-4" aria-hidden="true" />
                    )}
                    {RATER_LABEL[t]}
                  </span>
                  {!on && <span className="text-sm">ไม่ได้เปิดในรอบนี้</span>}
                </button>
              );
            })}
          </div>
          <p className="text-muted-foreground mt-1 text-sm">{meaning}</p>
          {RATER_TYPES.some((t) => !enabled.has(t)) && (
            <p className="text-muted-foreground text-sm">
              ประเภทสีเทาเลือกไม่ได้ เพราะรอบนี้ไม่ได้เปิดไว้ ถ้าต้องใช้ ให้เปิดเพิ่มที่ขั้นที่ 1
            </p>
          )}
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            className="h-11 md:h-9"
            onClick={toggleAllShown}
            disabled={selectable.length === 0}
          >
            {allShownOn
              ? `ไม่เลือกทั้งหมดที่เห็น ${selectable.length} คน`
              : `เลือกทั้งหมดที่เห็น ${selectable.length} คน`}
          </Button>
          <span className="text-muted-foreground text-sm tabular-nums">
            แสดง {shown.length} จาก {pool.length} คน
          </span>
          <span className="text-muted-foreground ml-auto text-sm max-sm:hidden">
            กด Shift ค้างไว้แล้วคลิกเพื่อเลือกเป็นช่วง
          </span>
        </div>

        <div className="grid shrink-0 gap-3 md:grid-cols-[minmax(0,1fr)_15rem]">
          <ul
            role="listbox"
            aria-multiselectable="true"
            aria-label={
              forRaters ? "รายชื่อผู้ประเมินที่เลือกได้" : "รายชื่อคนที่เลือกให้ประเมินได้"
            }
            className="border-border max-h-[45dvh] min-h-48 overflow-y-auto rounded-lg border"
          >
            {shown.length === 0 && (
              <li className="text-muted-foreground px-3 py-6 text-sm">
                ไม่พบชื่อที่ค้นหา ลองพิมพ์ชื่อสั้นลง หรือเปลี่ยนฝ่ายเป็น ทุกฝ่าย
              </li>
            )}
            {shown.map((c, i) => {
              const locked = takenIds.has(c.id);
              const on = locked || sel.has(c.id);
              const load = loads.get(c.id) ?? 0;
              return (
                <li
                  key={c.id}
                  role="option"
                  aria-selected={on}
                  aria-disabled={locked || undefined}
                  className="border-border border-b last:border-b-0"
                >
                  <button
                    type="button"
                    disabled={locked || unusable}
                    onClick={(e) => toggle(i, !sel.has(c.id), e.shiftKey)}
                    className={cn(
                      "flex min-h-12 w-full items-center gap-3 px-3 py-1.5 text-left text-sm",
                      locked ? "bg-muted/60" : "hover:bg-accent/50",
                      on && !locked && "bg-accent/60",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-[4px] border",
                        on
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-[color:var(--field-border)] bg-[var(--field-bg)]",
                      )}
                      aria-hidden="true"
                    >
                      {on && <Check className="size-3.5" />}
                    </span>
                    <PersonAvatar
                      name={c.name}
                      gender={c.gender}
                      seed={c.id}
                      src={c.avatarUrl}
                      className="size-8"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words">{c.name}</span>
                      <span className="text-muted-foreground block text-sm">{c.department}</span>
                    </span>
                    {locked ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold">
                        <Check className="size-4" aria-hidden="true" /> {lockedWord}
                      </span>
                    ) : forRaters && type !== "SELF" ? (
                      <span className="text-muted-foreground shrink-0 text-sm tabular-nums">
                        ประเมินอยู่ {load} คน
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>

          <aside
            aria-label="คนที่เลือกไว้"
            className="border-border hidden max-h-[45dvh] overflow-y-auto rounded-lg border p-3 md:block"
          >
            <b className="text-sm tabular-nums">เลือกแล้ว {picked.length} คน</b>
            {picked.length === 0 ? (
              <p className="text-muted-foreground mt-2 text-sm">
                ยังไม่ได้เลือกใคร ติ๊กรายชื่อทางซ้ายได้เลย
              </p>
            ) : (
              <ul className="mt-2 space-y-1">
                {picked.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 break-words">{c.name}</span>
                    <button
                      type="button"
                      aria-label={`เอา ${c.name} ออกจากที่เลือก`}
                      disabled={unusable}
                      onClick={() => setMany([c.id], false)}
                      className="text-muted-foreground hover:text-foreground relative inline-flex size-10 shrink-0 items-center justify-center"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {picked.length > 0 && (
              <button
                type="button"
                className="text-primary mt-3 min-h-11 text-sm underline md:min-h-9"
                onClick={() => setSel(new Set())}
              >
                ล้างที่เลือกทั้งหมด
              </button>
            )}
          </aside>
        </div>

        <div className="text-muted-foreground space-y-1 text-sm">
          {type !== "SELF" && (
            <Note>
              ไม่แสดง {subject.name} เพราะประเภทนี้ไม่ให้ประเมินตัวเอง ถ้าต้องการ เลือกประเภท ตนเอง
            </Note>
          )}
          {type === "SELF" && pool.length === 0 && (
            <Note>
              {subject.name} ไม่ได้อยู่ในรอบนี้ จึงให้ประเมินตนเองไม่ได้ ต้องเพิ่มเข้ารอบที่ขั้นที่ 2
              ผู้เข้าร่วมก่อน
            </Note>
          )}
          {outside > 0 && (
            <Note>
              ไม่แสดง {outside} คนที่ไม่ได้อยู่ในรอบนี้ ต้องเพิ่มเข้ารอบที่ขั้นที่ 2
              ผู้เข้าร่วมก่อนจึงจะเลือกได้
            </Note>
          )}
        </div>

        {over.length > 0 && (
          <div
            className="border-warning/40 bg-warning/10 rounded-lg border px-3.5 py-2.5 text-sm"
            role="status"
          >
            <p className="flex items-center gap-1.5 font-semibold">
              <TriangleAlert className="size-4" aria-hidden="true" /> เกินเกณฑ์ {over.length} คน
            </p>
            <ul className="mt-1 tabular-nums">
              {over.slice(0, 5).map((w) => (
                <li key={w.raterId}>
                  {nameOf.get(w.raterId) ?? "ไม่ทราบชื่อ"} จะประเมิน {w.after} คน เกินเกณฑ์{" "}
                  {MAX_LOAD} คน
                </li>
              ))}
              {over.length > 5 && <li>และอีก {over.length - 5} คน</li>}
            </ul>
            <p className="text-muted-foreground mt-1">
              บันทึกได้ตามปกติ ระบบแค่เตือน HR เป็นคนตัดสิน
            </p>
          </div>
        )}
      </div>

      <div className="bg-muted -mx-4 -mb-4 flex shrink-0 flex-wrap items-center gap-3 rounded-b-lg border-t px-4 py-3">
        <div className="min-w-0 flex-1 text-sm tabular-nums" aria-live="polite">
          <b>เลือกแล้ว {picked.length} คน</b>
          <span className="text-muted-foreground block">
            {pairs.length > 0
              ? `จะเพิ่ม ${pairs.length} คู่ประเภท${RATER_LABEL[type]}`
              : "ยังไม่ได้เลือกใคร"}
          </span>
        </div>
        <Button variant="outline" className="h-11 md:h-10" onClick={onClose} disabled={saving}>
          ยกเลิก
        </Button>
        <Button className="h-11 md:h-10" disabled={unusable || pairs.length === 0} onClick={submit}>
          {saving && <Spinner />}
          {saving ? "กำลังบันทึก" : `เพิ่ม ${pairs.length} คู่`}
        </Button>
        {pairs.length === 0 && (
          <p className="text-muted-foreground w-full text-sm">
            ปุ่มกดไม่ได้ เพราะยังไม่ได้เลือกใคร
          </p>
        )}
      </div>
    </div>
  );
}

const ORDER: RaterType[] = ["MANAGER", "SELF", "PEER", "SUBORDINATE"];

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5">
      <Info className="mt-1 size-3.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** The picker in its own dialog: a full-screen sheet on phones. */
export function PairPickerDialog({
  round,
  subject,
  busy,
  onAdd,
  onClose,
}: {
  round: RoundDetail;
  subject: PickerSubject;
  busy: boolean;
  onAdd: (pairs: Match[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const forRaters = subject.direction === "raters";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <PickerShell>
        <DialogHeader>
          <DialogTitle>
            {forRaters
              ? `เพิ่มผู้ประเมินของ ${subject.name}`
              : `เพิ่มคนให้ ${subject.name} ประเมิน`}
          </DialogTitle>
          <DialogDescription>
            ติ๊กได้หลายคน แล้วกดเพิ่มครั้งเดียว บันทึกทันที และยกเลิกได้ภายใน 10 วินาที
          </DialogDescription>
        </DialogHeader>
        <PairPickerBody
          round={round}
          subject={subject}
          busy={busy}
          onAdd={onAdd}
          onClose={onClose}
        />
      </PickerShell>
    </Dialog>
  );
}

/** Shared dialog frame for the picker: roomy on desktop, full screen on phones. */
export function PickerShell({ children }: { children: ReactNode }) {
  return (
    <DialogContent className="gv-thai-lh flex max-h-[92dvh] flex-col overflow-hidden max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none sm:max-w-4xl">
      {children}
    </DialogContent>
  );
}
