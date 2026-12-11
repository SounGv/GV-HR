"use client";

import { Delta, fmt } from "./detail-report-tables";
import { MIN_TEAM_SIZE } from "./exec-summary-rules";

/**
 * Two rounds side by side, one row per department: a hollow dot for the earlier round, a blue dot for the later one and a plain line between
 * them (the change is the length of the line and the arrow beside it). The track behind is pale red / yellow / green for under 80,
 * 80-89 and 90+, and the zones are named above it, so the colour is never the only cue. Teams under MIN_TEAM_SIZE show no score.
 */

export interface DumbbellRow {
  name: string;
  count: number;
  a: number | null;
  b: number | null;
  /** The line under the name; "N คน" by default (a person's row has none to show). */
  sub?: string;
  /** Makes the name a button (opens that team or person). */
  onPick?: () => void;
}

const LO = 60;
const pos = (v: number) => ((Math.min(Math.max(v, LO), 100) - LO) / (100 - LO)) * 100;
/** A dot is 16px wide, so 60 and 100 sit 8px inside the track ends instead of poking out of the box (and past a narrow screen). */
const IN = 8;
const at = (p: number) => `calc(${IN}px + (100% - ${IN * 2}px) * ${p / 100})`;
const span = (p: number) => `calc((100% - ${IN * 2}px) * ${p / 100})`;
const mix = (token: string, pct: number) => `color-mix(in srgb, ${token} ${pct}%, var(--card))`;
const TRACK = `linear-gradient(to right, ${mix("var(--band-watch-dot)", 16)} 0 ${at(50)}, ${mix("var(--band-ok-dot)", 18)} ${at(50)} ${at(75)}, ${mix("var(--band-good-dot)", 16)} ${at(75)} 100%)`;
const COLS = "md:grid-cols-[10rem_minmax(0,1fr)_13rem]";

function Axis() {
  return (
    <div aria-hidden="true" className={`grid gap-1 md:gap-3 ${COLS}`}>
      <span className="hidden md:block" />
      <div>
        <div className="relative h-5 text-xs text-muted-foreground">
          {[60, 70, 80, 90, 100].map((k) => (
            <span key={k} className="absolute -translate-x-1/2" style={{ left: at(pos(k)) }}>
              {k}
            </span>
          ))}
        </div>
        <div className="relative h-5 text-xs text-muted-foreground">
          {(
            [
              ["ควรดู", 70],
              ["ปกติ", 85],
              ["ดี", 95],
            ] as const
          ).map(([t, k]) => (
            <span key={t} className="absolute -translate-x-1/2" style={{ left: at(pos(k)) }}>
              {t}
            </span>
          ))}
        </div>
      </div>
      <span className="hidden md:block" />
    </div>
  );
}

/** `minCount` is the team size under which no score is shown (people rows pass 0: one person is the row). */
export function Dumbbell({ rows, labelA, labelB, minCount = MIN_TEAM_SIZE }: { rows: DumbbellRow[]; labelA: string; labelB: string; minCount?: number }) {
  return (
    <div>
      <Axis />
      <ul className="divide-y divide-border">
        {rows.map((r, i) => {
          const small = r.count < minCount;
          const d = r.a !== null && r.b !== null ? Math.round((r.b - r.a) * 10) / 10 : null;
          return (
            <li key={`${r.name}-${i}`} className={`grid gap-1.5 py-3 md:items-center md:gap-3 ${COLS}`}>
              <div className="flex items-baseline justify-between gap-2 md:block">
                {r.onPick ? (
                  <button type="button" onClick={r.onPick} className="min-h-11 text-left leading-snug font-medium text-primary hover:underline md:min-h-0">
                    {r.name}
                  </button>
                ) : (
                  <b className="font-medium leading-snug">{r.name}</b>
                )}
                <span className="text-xs text-muted-foreground md:block">{r.sub ?? `${r.count} คน`}</span>
              </div>
              {small ? (
                <p className="text-sm text-muted-foreground md:col-span-2">แผนกเล็ก มีไม่ถึง {MIN_TEAM_SIZE} คน ไม่แสดงคะแนนแผนก ดูได้ที่แท็บรายคน</p>
              ) : (
                <>
                  <div
                    className="relative h-[26px] rounded-full"
                    style={{ background: TRACK }}
                    role="img"
                    aria-label={`${r.name} ${labelA} ${fmt(r.a)} เป็น ${labelB} ${fmt(r.b)}`}
                    title={`${r.name}: ${labelA} ${fmt(r.a)} เป็น ${labelB} ${fmt(r.b)}`}
                  >
                    {r.a !== null && r.b !== null && (
                      <span className="absolute top-[11px] h-1 rounded-full bg-muted-foreground/60" style={{ left: at(Math.min(pos(r.a), pos(r.b))), width: span(Math.abs(pos(r.a) - pos(r.b))) }} />
                    )}
                    {r.a !== null && <span className="absolute top-[5px] size-4 -translate-x-1/2 rounded-full border-2 border-muted-foreground/70 bg-card" style={{ left: at(pos(r.a)) }} />}
                    {r.b !== null && <span className="absolute top-[5px] size-4 -translate-x-1/2 rounded-full border-2 border-card bg-[var(--chart-1)] ring-1 ring-[var(--chart-1)]/40" style={{ left: at(pos(r.b)) }} />}
                  </div>
                  <div className="text-sm tabular-nums md:text-right">
                    <span className="text-muted-foreground">{fmt(r.a)} เป็น</span> <b>{fmt(r.b)}</b> <Delta value={d} />
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-3.5 rounded-full border-2 border-muted-foreground/70 bg-card" aria-hidden="true" />
          {labelA}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-3.5 rounded-full bg-[var(--chart-1)]" aria-hidden="true" />
          {labelB}
        </span>
        <span>พื้นหลังอ่อน: ควรดู ต่ำกว่า 80 · ปกติ 80-89 · ดี 90 ขึ้นไป · แกน 60 ถึง 100</span>
      </p>
    </div>
  );
}
