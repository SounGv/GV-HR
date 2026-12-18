/**
 * Pure rules for appraisal rounds: matching raters from the org chart, deciding
 * whether a round can open, and planning who gets which invitation.
 *
 * No imports and Bangkok calendar days as UTC-midnight dates, so it can be
 * checked with `node --experimental-strip-types scripts/check-appraisal-round.mjs`.
 */

export type RaterType = "SELF" | "MANAGER" | "PEER" | "SUBORDINATE";
export const RATER_TYPES: readonly RaterType[] = ["SELF", "MANAGER", "PEER", "SUBORDINATE"];

/** 90° = manager; 180° adds self; 270° adds peers; 360° adds subordinates; UP = only the team rating its manager. */
export const PRESETS: Record<"90" | "180" | "270" | "360" | "UP", readonly RaterType[]> = {
  "90": ["MANAGER"],
  "180": ["MANAGER", "SELF"],
  "270": ["MANAGER", "SELF", "PEER"],
  "360": ["MANAGER", "SELF", "PEER", "SUBORDINATE"],
  UP: ["SUBORDINATE"],
};

/**
 * Starting weights per preset: none. Favpo, which GV used until now, sets no weight between perspectives (its weight grid is empty), so
 * results are plain averages; with no weights every perspective that answered counts equally (see scoring.ts). HR can still set weights
 * that total 100 in the round. Shared by the round wizard and recurring rounds.
 */
export const PRESET_WEIGHTS: Record<keyof typeof PRESETS, Partial<Record<RaterType, number>>> = {
  "90": {},
  "180": {},
  "270": {},
  "360": {},
  UP: {},
};

/** Peers picked automatically for one person: colleagues under the same manager, at most this many. */
export const PEER_LIMIT = 5;
/** A rater with more than this many people to rate is flagged for HR to look at. */
export const MAX_LOAD = 12;
/** Reminder goes out when the round closes within this many days. */
export const REMIND_BEFORE_DAYS = 2;

export interface RosterPerson {
  id: string;
  managerId: string | null;
  active: boolean;
}

export interface Match {
  participantId: string;
  raterId: string;
  raterType: RaterType;
}

export type ExceptionKind = "NO_MANAGER" | "NO_PEERS" | "NO_RATER" | "OVERLOADED";

export interface MatchException {
  kind: ExceptionKind;
  /** The participant (or, for OVERLOADED, the rater). */
  employeeId: string;
  detail?: number;
}

export interface MatchResult {
  matches: Match[];
  exceptions: MatchException[];
}

/**
 * Works out who rates whom from the reporting line. Raters must be active.
 * Manager: the person's manager. Peers: other people under the same manager
 * (stable order, up to PEER_LIMIT). Subordinates: the people who report to the
 * participant (people with no reports simply have none, which is normal).
 */
export function matchRaters(
  participantIds: readonly string[],
  roster: readonly RosterPerson[],
  types: readonly RaterType[],
): MatchResult {
  const byId = new Map(roster.map((p) => [p.id, p]));
  const reportsOf = new Map<string, RosterPerson[]>();
  for (const p of roster) {
    if (!p.managerId) continue;
    reportsOf.set(p.managerId, [...(reportsOf.get(p.managerId) ?? []), p]);
  }
  const matches: Match[] = [];
  const exceptions: MatchException[] = [];
  const seen = new Set<string>();
  const add = (participantId: string, raterId: string, raterType: RaterType) => {
    const key = `${participantId}|${raterId}|${raterType}`;
    if (seen.has(key)) return;
    seen.add(key);
    matches.push({ participantId, raterId, raterType });
  };

  for (const pid of participantIds) {
    const person = byId.get(pid);
    let count = 0;
    const before = matches.length;

    if (types.includes("SELF") && person?.active) add(pid, pid, "SELF");

    if (types.includes("MANAGER")) {
      const manager = person?.managerId ? byId.get(person.managerId) : undefined;
      if (manager?.active) add(pid, manager.id, "MANAGER");
      else exceptions.push({ kind: "NO_MANAGER", employeeId: pid });
    }

    if (types.includes("PEER")) {
      const peers = person?.managerId
        ? (reportsOf.get(person.managerId) ?? []).filter((p) => p.id !== pid && p.active).slice(0, PEER_LIMIT)
        : [];
      if (peers.length === 0) exceptions.push({ kind: "NO_PEERS", employeeId: pid });
      for (const peer of peers) add(pid, peer.id, "PEER");
    }

    if (types.includes("SUBORDINATE")) {
      for (const sub of reportsOf.get(pid) ?? []) if (sub.active) add(pid, sub.id, "SUBORDINATE");
    }

    count = matches.length - before;
    if (count === 0) exceptions.push({ kind: "NO_RATER", employeeId: pid });
  }

  for (const [raterId, n] of loadsOf(matches)) if (n > MAX_LOAD) exceptions.push({ kind: "OVERLOADED", employeeId: raterId, detail: n });

  return { matches, exceptions };
}

/** A rater's workload in the unit the server uses for OVERLOADED: one per (person rated, type), a person's own SELF pair excluded. */
export function loadsOf(matches: readonly Match[]): Map<string, number> {
  const load = new Map<string, number>();
  for (const m of matches) if (m.raterId !== m.participantId) load.set(m.raterId, (load.get(m.raterId) ?? 0) + 1);
  return load;
}

/** What HR set by hand on top of the org-chart matching: pairs to add and pairs to take out. `participantId` is the person being rated. */
export interface RaterPairOverrides {
  add: Match[];
  remove: Match[];
  /** Peers are only the pairs HR picks: the same-manager peers are not added automatically (cross-team collaborators). */
  manualPeers?: boolean;
}

/** The rater types the org chart fills in by itself; PEER is left out when HR picks the peers by hand. */
export function autoRaterTypes(types: readonly RaterType[], overrides: RaterPairOverrides | null | undefined): readonly RaterType[] {
  return overrides?.manualPeers ? types.filter((t) => t !== "PEER") : types;
}

export const pairKey = (m: Match) => `${m.participantId}|${m.raterId}|${m.raterType}`;

/** A well-formed overrides object from whatever was stored (anything else means "nothing set by hand"). */
export function readOverrides(raw: unknown): RaterPairOverrides {
  const list = (v: unknown): Match[] =>
    Array.isArray(v)
      ? v.filter(
          (x): x is Match =>
            !!x &&
            typeof x === "object" &&
            typeof (x as Match).participantId === "string" &&
            typeof (x as Match).raterId === "string" &&
            RATER_TYPES.includes((x as Match).raterType),
        )
      : [];
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { add: list(o.add), remove: list(o.remove), ...(o.manualPeers === true ? { manualPeers: true } : {}) };
}

/** The overrides after HR adds one pair: if it had been taken out it comes back, otherwise it is added once. */
export function addPair(ov: RaterPairOverrides, m: Match): RaterPairOverrides {
  const k = pairKey(m);
  if (ov.remove.some((x) => pairKey(x) === k)) return { ...ov, remove: ov.remove.filter((x) => pairKey(x) !== k) };
  if (ov.add.some((x) => pairKey(x) === k)) return ov;
  return { ...ov, add: [...ov.add, m] };
}

/** The overrides after HR removes one rater: a hand-set one is simply dropped, an automatic one is recorded as taken out. */
export function removePair(ov: RaterPairOverrides, m: Match): RaterPairOverrides {
  const k = pairKey(m);
  if (ov.add.some((x) => pairKey(x) === k)) return { ...ov, add: ov.add.filter((x) => pairKey(x) !== k) };
  if (ov.remove.some((x) => pairKey(x) === k)) return ov;
  return { ...ov, remove: [...ov.remove, m] };
}

/**
 * Adds many pairs in one go. Pairs that repeat inside the list, or are already in the final list (`existing`: the
 * org-chart pairs plus the hand-set ones), are skipped so the stored overrides stay small and the "hand-set" tag stays
 * honest. `added` is exactly what changed, so an undo can take out just those pairs.
 */
export function addManyPairs(
  ov: RaterPairOverrides,
  pairs: readonly Match[],
  existing: readonly Match[] = [],
): { overrides: RaterPairOverrides; added: Match[] } {
  const have = new Set(existing.map(pairKey));
  const added: Match[] = [];
  let overrides = ov;
  for (const m of pairs) {
    const k = pairKey(m);
    if (have.has(k)) continue;
    have.add(k);
    const next = addPair(overrides, m);
    if (next !== overrides) {
      overrides = next;
      added.push(m);
    }
  }
  return { overrides, added };
}

/** The overrides after HR takes out many pairs at once. The inverse of `addManyPairs` for the pairs it reported as `added`. */
export function removeManyPairs(ov: RaterPairOverrides, pairs: readonly Match[]): RaterPairOverrides {
  return pairs.reduce((acc, m) => removePair(acc, m), ov);
}

/** One person being rated and the raters they have now (the shape of a matching row). */
export interface LoadRow {
  employeeId: string;
  raters: readonly { id: string; type: RaterType }[];
}

/** Every pair in the matching rows, as `Match` objects. */
export function rowPairs(rows: readonly LoadRow[]): Match[] {
  return rows.flatMap((row) => row.raters.map((r) => ({ participantId: row.employeeId, raterId: r.id, raterType: r.type })));
}

export interface LoadAfter {
  raterId: string;
  before: number;
  after: number;
  over: boolean;
}

/** Every rater's workload as it stands in `rows`. */
export function raterLoads(rows: readonly LoadRow[]): Map<string, number> {
  return loadsOf(rowPairs(rows));
}

/** For every rater named in `adds`: their workload now, with the new pairs, and whether it passes MAX_LOAD. Pairs already in `rows` count once. */
export function workloadAfter(rows: readonly LoadRow[], adds: readonly Match[]): LoadAfter[] {
  const current = rowPairs(rows);
  const load = loadsOf(current);
  const have = new Set(current.map(pairKey));
  const extra = new Map<string, number>();
  for (const m of adds) {
    const k = pairKey(m);
    if (have.has(k)) continue;
    have.add(k);
    if (m.raterId !== m.participantId) extra.set(m.raterId, (extra.get(m.raterId) ?? 0) + 1);
  }
  const ids = new Set(adds.map((m) => m.raterId));
  return [...ids].map((raterId) => {
    const before = load.get(raterId) ?? 0;
    const after = before + (extra.get(raterId) ?? 0);
    return { raterId, before, after, over: after > MAX_LOAD };
  });
}

export interface OverrideContext {
  participantIds: readonly string[];
  roster: readonly RosterPerson[];
  types: readonly RaterType[];
}

/**
 * Puts HR's hand-set pairs on top of the automatic matching. Removing wins over the automatic list; adding is ignored
 * (and counted) when it cannot apply: the person is not in the round, the rater is not an active employee, the type is
 * not one the round uses, someone rates themself under a type other than SELF, or SELF is set for another person.
 * The exceptions are worked out again from the final list, so a person HR gave a rater to is no longer "without a rater".
 */
export function applyRaterOverrides(
  auto: MatchResult,
  overrides: RaterPairOverrides | null | undefined,
  ctx: OverrideContext,
): MatchResult & { ignored: number } {
  const removeKeys = new Set((overrides?.remove ?? []).map(pairKey));
  const people = new Map(ctx.roster.map((p) => [p.id, p]));
  const inRound = new Set(ctx.participantIds);
  const matches = auto.matches.filter((m) => !removeKeys.has(pairKey(m)));
  const seen = new Set(matches.map(pairKey));
  let ignored = 0;
  for (const m of overrides?.add ?? []) {
    const rater = people.get(m.raterId);
    const valid =
      inRound.has(m.participantId) &&
      !!rater?.active &&
      ctx.types.includes(m.raterType) &&
      (m.raterType === "SELF" ? m.raterId === m.participantId : m.raterId !== m.participantId);
    if (!valid) {
      ignored++;
      continue;
    }
    if (removeKeys.has(pairKey(m)) || seen.has(pairKey(m))) continue;
    seen.add(pairKey(m));
    matches.push(m);
  }

  const exceptions: MatchException[] = [];
  const byPerson = new Map<string, Match[]>();
  for (const m of matches) {
    const list = byPerson.get(m.participantId);
    if (list) list.push(m);
    else byPerson.set(m.participantId, [m]);
  }
  for (const pid of ctx.participantIds) {
    const mine = byPerson.get(pid) ?? [];
    if (ctx.types.includes("MANAGER") && !mine.some((m) => m.raterType === "MANAGER")) exceptions.push({ kind: "NO_MANAGER", employeeId: pid });
    if (ctx.types.includes("PEER") && !mine.some((m) => m.raterType === "PEER")) exceptions.push({ kind: "NO_PEERS", employeeId: pid });
    if (mine.length === 0) exceptions.push({ kind: "NO_RATER", employeeId: pid });
  }
  for (const [raterId, n] of loadsOf(matches)) if (n > MAX_LOAD) exceptions.push({ kind: "OVERLOADED", employeeId: raterId, detail: n });
  return { matches, exceptions, ignored };
}

/**
 * Selected perspectives either carry no weight at all (every perspective counts equally, like Favpo) or total exactly 100.
 * Returns the total, whether it is the "no weights" case, and whether it is valid.
 */
export function perspectiveTotal(types: readonly RaterType[], weights: Partial<Record<RaterType, number>>) {
  const total = types.reduce((sum, t) => sum + (weights[t] ?? 0), 0);
  return { total, equal: total === 0, ok: types.length > 0 && (total === 100 || total === 0) };
}

export interface RoundState {
  formPublished: boolean;
  participantCount: number;
  raterTypes: readonly RaterType[];
  weights: Partial<Record<RaterType, number>>;
  /** Participants who ended up with no rater at all after matching. */
  withoutRater: number;
  startIso: string | null;
  endIso: string | null;
  /** Today in Bangkok. When given, a round whose end day is already past cannot open. */
  todayIso?: string;
}

/** True once the round's end day is over (Bangkok dates): answers are taken through the end day itself, not after it. */
export const endPassed = (endIso: string | null, todayIso: string): boolean => !!endIso && endIso < todayIso;

/**
 * The round status a rater sees: an OPEN round whose end day is over reads as CLOSED, so it leaves "ที่ต้องประเมิน"
 * and the badge. Nothing closes the round itself (HR does, with "ปิดรอบ"), so when HR moves the end day with
 * "เลื่อนวันปิดรอบ" it reads as OPEN again. HR's own screens keep the real status.
 */
export const raterRoundStatus = <S extends string>(status: S, endIso: string | null, todayIso: string): S | "CLOSED" =>
  status === "OPEN" && endPassed(endIso, todayIso) ? "CLOSED" : status;

export interface Check {
  key: "form" | "people" | "raters" | "schedule";
  ok: boolean;
  why: string;
}

/** The readiness list: a round can open only when every row is ok. */
export function roundChecks(s: RoundState): Check[] {
  const pers = perspectiveTotal(s.raterTypes, s.weights);
  return [
    { key: "form", ok: s.formPublished, why: "ยังไม่ได้เลือกแบบประเมินที่ใช้งานอยู่" },
    { key: "people", ok: s.participantCount > 0, why: "ยังไม่ได้เลือกผู้ถูกประเมิน" },
    {
      key: "raters",
      ok: pers.ok && s.withoutRater === 0,
      why:
        s.raterTypes.length === 0
          ? "ยังไม่ได้เลือกผู้ประเมิน"
          : !pers.ok
            ? `น้ำหนักผู้ประเมินรวม ${pers.total}% ต้องเป็น 100% หรือเว้นว่างทั้งหมด`
            : `มี ${s.withoutRater} คนที่ยังไม่มีผู้ประเมิน`,
    },
    {
      key: "schedule",
      ok: !!(s.startIso && s.endIso && s.endIso >= s.startIso) && !(s.todayIso && endPassed(s.endIso, s.todayIso)),
      why: !(s.startIso && s.endIso)
        ? "ยังไม่ได้เลือกวันเปิดและวันปิดรอบ"
        : s.endIso < s.startIso
          ? "วันปิดต้องไม่ก่อนวันเปิด"
          : "วันปิดรอบผ่านไปแล้ว เลื่อนวันปิดก่อนเปิดรอบ",
    },
  ];
}

/** Send the invitations now when the start day is today or past, otherwise wait for it. */
export const sendMode = (startIso: string, todayIso: string): "NOW" | "SCHEDULED" => (startIso <= todayIso ? "NOW" : "SCHEDULED");

export interface InvitationLine {
  raterId: string;
  /** How many different people this rater has to rate (a rater is messaged once, not once per person). */
  count: number;
}

export interface InvitationPlan {
  lines: InvitationLine[];
  total: number;
  withLine: number;
  appOnly: number;
  /** Raters with no login or no employee record: nothing can be delivered to them. */
  unreachable: number;
}

/** One message per rater. `lineOf`/`reachable` come from the employee records. */
export function planInvitations(
  matches: readonly Match[],
  lineLinked: ReadonlySet<string>,
  reachable: ReadonlySet<string>,
): InvitationPlan {
  const people = new Map<string, Set<string>>();
  for (const m of matches) {
    const set = people.get(m.raterId) ?? new Set<string>();
    set.add(m.participantId);
    people.set(m.raterId, set);
  }
  const lines = [...people.entries()].map(([raterId, set]) => ({ raterId, count: set.size }));
  const sendable = lines.filter((l) => reachable.has(l.raterId));
  return {
    lines,
    total: sendable.length,
    withLine: sendable.filter((l) => lineLinked.has(l.raterId)).length,
    appOnly: sendable.filter((l) => !lineLinked.has(l.raterId)).length,
    unreachable: lines.length - sendable.length,
  };
}

/** Should a reminder go out today for a round ending on `endIso`? Only in the last REMIND_BEFORE_DAYS days, never after it ends. */
export function shouldRemind(endIso: string, todayIso: string): boolean {
  const days = Math.round((Date.parse(`${endIso}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000);
  return days >= 0 && days <= REMIND_BEFORE_DAYS;
}

/** Why "เตือนคนนี้" would send nothing (or "SENT" when it can send): what the rater has left, who got the invitation, and the one-hour gap. */
export type RemindOneReason = "SENT" | "DONE" | "NOT_INVITED" | "RECENT";
export function remindOneReason(open: { notifiedAt: Date | null; remindedAt: Date | null }[], nowMs: number, gapMs = 3_600_000): RemindOneReason {
  if (open.length === 0) return "DONE";
  const invited = open.filter((a) => a.notifiedAt);
  if (invited.length === 0) return "NOT_INVITED";
  return invited.every((a) => a.remindedAt && a.remindedAt.getTime() >= nowMs - gapMs) ? "RECENT" : "SENT";
}
