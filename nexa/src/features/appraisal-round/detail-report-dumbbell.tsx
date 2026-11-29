"use client";

import { Delta, fmt } from "./detail-report-tables";
import { MIN_TEAM_SIZE } from "./exec-summary-rules";

/**
 * Two rounds side by side, one row per team: a hollow dot for the earlier round, a blue dot for the later one and a plain line between
 * them (the change is the length of the line and the arrow beside it). The track behind is pale red / yellow / green for under 80,
 * 80-89 and 90+, and the zones are named above it, so the colour is never the only cue. Teams under MIN_TEAM_SIZE show no score.
 */

export interface DumbbellRow {
  name: string;
  count: number;
  a: number | null;
  b: number | null;
}

const LO = 60;
const pos = (v: number) => ((Math.min(Math.max(v, LO), 100) - LO) / (100 - LO)) * 100;
const mix = (token: string, pct: number) => `color-mix(in srgb, ${token} ${pct}%, var(--card))`;
const TRACK = `linear-gradient(to right, ${mix("var(--status-absent-dot)", 16)} 0 50%, ${mix("var(--status-late-dot)", 22)} 50% 75%, ${mix("var(--status-normal-dot)", 16)} 75% 100%)`;
const COLS = "md:grid-cols-[10rem_minmax(0,1fr)_13rem]";

function Axis() {
  return (
    <div aria-hidden="true" className={`grid gap-1 md:gap-3 ${COLS}`}>
      <span className="hidden md:block" />
      <div>
        <div className="relative h-5 text-xs text-muted-foreground">
          {[60, 70, 80, 90, 100].map((k) => (
            <span key={k} className="absolute -translate-x-1/2" style={{ left: `${pos(k)}%` }}>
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
            <span key={t} className="absolute -translate-x-1/2" style={{ left: `${pos(k)}%` }}>
              {t}
            </span>
          ))}
        </div>
      </div>
      <span className="hidden md:block" />
    </div>
  );
}

export function Dumbbell({ rows, labelA, labelB }: { rows: DumbbellRow[]; labelA: string; labelB: string }) {
  return (
    <div>
      <Axis />
      <ul className="divide-y divide-border">
        {rows.map((r) => {
          const small = r.count < MIN_TEAM_SIZE;
          const d = r.a !== null && r.b !== null ? Math.round((r.b - r.a) * 10) / 10 : null;
          return (
            <li key={r.name} className={`grid gap-1.5 py-3 md:items-center md:gap-3 ${COLS}`}>
              <div className="flex items-baseline justify-between gap-2 md:block">
                <b className="font-medium leading-snug">{r.name}</b>
                <span className="text-xs text-muted-foreground md:block">{r.count} คน</span>
              </div>
              {small ? (
                <p className="text-sm text-muted-foreground md:col-span-2">ทีมเล็ก มีไม่ถึง {MIN_TEAM_SIZE} คน ไม่แสดงคะแนนทีม ดูได้ที่แท็บรายคน</p>
              ) : (
                <>
                  <div
                    className="relative h-[26px] rounded-full"
                    style={{ background: TRACK }}
                    role="img"
                    aria-label={`${r.name} ${labelA} ${fmt(r.a)} เป็น ${labelB} ${fmt(r.b)}`}
                    title={`${r.name}: ${labelA} ${fmt(r.a)} → ${labelB} ${fmt(r.b)}`}
                  >
                    {r.a !== null && r.b !== null && (
                      <span className="absolute top-[11px] h-1 rounded-full bg-muted-foreground/60" style={{ left: `${Math.min(pos(r.a), pos(r.b))}%`, width: `${Math.abs(pos(r.a) - pos(r.b))}%` }} />
                    )}
                    {r.a !== null && <span className="absolute top-[5px] size-4 -translate-x-1/2 rounded-full border-2 border-muted-foreground/70 bg-card" style={{ left: `${pos(r.a)}%` }} />}
                    {r.b !== null && <span className="absolute top-[5px] size-4 -translate-x-1/2 rounded-full border-2 border-card bg-[var(--chart-1)] ring-1 ring-[var(--chart-1)]/40" style={{ left: `${pos(r.b)}%` }} />}
                  </div>
                  <div className="text-sm tabular-nums md:text-right">
                    <span className="text-muted-foreground">{fmt(r.a)} →</span> <b>{fmt(r.b)}</b> <Delta value={d} />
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
