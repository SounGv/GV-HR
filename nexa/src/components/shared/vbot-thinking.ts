"use client";

import { useEffect, useState } from "react";

/** Ticks once a second while `running`, so the wait shows progress instead of looking frozen. */
export function useElapsed(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    setSeconds(0);
    const started = Date.now();
    const t = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, [running]);
  return seconds;
}

/**
 * One น้องวีบอท per screen: while a thinking น้องวีบอท is on the page, the sidebar card shows a sparkle instead of its own
 * น้องวีบอท (`body[data-vbot-busy]` in globals.css, the same swap the news ticker uses).
 *
 * @param onStage True while the thinking น้องวีบอท is shown.
 */
// Several places can put the mascot on stage at once (the chat panel and its running question), so the sidebar card only goes back to
// the mascot when the last one lets go.
let onStageCount = 0;

export function useVBotOnStage(onStage: boolean): void {
  useEffect(() => {
    if (!onStage) return;
    onStageCount++;
    document.body.dataset.vbotBusy = "1";
    return () => {
      onStageCount = Math.max(0, onStageCount - 1);
      if (onStageCount === 0) delete document.body.dataset.vbotBusy;
    };
  }, [onStage]);
}

/**
 * What the waiting line says after `seconds`. It follows the clock, not the server's real steps, so it stays general and never
 * names a report it is not actually reading.
 *
 * @param seconds Seconds since the question was sent.
 */
export function thinkingStep(seconds: number): string {
  if (seconds < 5) return "กำลังอ่านคำถาม…";
  if (seconds < 15) return "กำลังค้นข้อมูลในระบบ…";
  if (seconds < 30) return "กำลังรวบรวมคำตอบ…";
  return "ใกล้เสร็จแล้ว คำถามนี้ต้องดึงข้อมูลหลายส่วน";
}
