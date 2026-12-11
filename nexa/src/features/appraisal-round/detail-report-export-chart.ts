import { chartPages, chartRows, type ChartRow, type ExportTable } from "./detail-report-export-rules";

/**
 * The export table as a picture of vertical bars (for the LINE group and for printing): one bar per person or department for the
 * last month picked, from 0, with a thick tick at the first month and small rings for the months between. A bar is red when the
 * score went down, green when it went up, grey when it did not move, and the change is also written under the name (▲ ▼ and the
 * points), so colour is never the only cue. Always white and light, two pixels per point, like detail-report-export-image.ts.
 */

const FONT = '"Leelawadee UI","Noto Sans Thai",Roboto,sans-serif';
const INK = "#212529";
const MUTED = "#4d555e";
const GRID = "#e3e7ec";
const DOWN = "#c62828";
const UP = "#17774a";
const SAME = "#5f6b7a";
const SCALE = 2;
const P = 40;
const AXIS = 56;
const PLOT_H = 360;

const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const toneOf = (d: number) => (d < 0 ? DOWN : d > 0 ? UP : SAME);
const toBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("สร้างรูปภาพไม่สำเร็จ"))), "image/png"));

/** A name cut with … so it fits the slot under its bar. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
  return `${s}…`;
}

async function page(t: ExportTable, rows: ChartRow[], pg: number, pages: number, skipped: number, madeOn: string): Promise<Blob> {
  const first = t.monthLabels[0] ?? "";
  const last = t.monthLabels[t.monthLabels.length - 1] ?? "";
  const hasMiddle = t.monthLabels.length > 2;
  const slot = t.format === "person" ? 80 : 120;
  const W = Math.max(880, P * 2 + AXIS + rows.length * slot);
  const T = P + 124;
  const plotB = T + PLOT_H;
  const notes = [...(skipped > 0 ? [`ไม่รวม ${skipped} ${t.format === "person" ? "คน" : "แผนก"}ที่ไม่มีคะแนนในเดือนแรกหรือเดือนสุดท้าย`] : []), ...t.notes];
  // The legend may take up to three lines on a narrow picture.
  const H = plotB + 112 + 96 + notes.length * 32 + 78;
  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("เบราว์เซอร์นี้สร้างรูปภาพไม่ได้");
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "middle";

  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText(`${t.format === "person" ? "คะแนนรายคน" : "คะแนนรายแผนก"} ${first} เทียบ ${last}`, P, P + 22);
  ctx.fillStyle = MUTED;
  ctx.font = `400 22px ${FONT}`;
  ctx.fillText(t.subtitle, P, P + 64);
  if (pages > 1) {
    ctx.textAlign = "right";
    ctx.font = `600 22px ${FONT}`;
    ctx.fillText(`รูป ${pg + 1} จาก ${pages}`, W - P, P + 22);
    ctx.textAlign = "left";
  }

  const y = (v: number) => T + PLOT_H * (1 - Math.min(Math.max(v, 0), 100) / 100);
  ctx.font = `400 20px ${FONT}`;
  for (const g of [0, 50, 100]) {
    ctx.fillStyle = GRID;
    ctx.fillRect(P + AXIS, y(g) - 0.5, W - P * 2 - AXIS, 1);
    ctx.fillStyle = MUTED;
    ctx.textAlign = "right";
    ctx.fillText(String(g), P + AXIS - 10, y(g));
  }

  rows.forEach((r, i) => {
    const cx = P + AXIS + slot * i + slot / 2;
    const bw = Math.min(40, slot * 0.58);
    const tone = toneOf(r.delta);
    ctx.fillStyle = tone;
    ctx.fillRect(cx - bw / 2, y(r.last), bw, plotB - y(r.last));
    // the first month: a thick tick with a white edge, so it shows on the bar and off it
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(cx - bw / 2 - 8, y(r.first) - 4.5, bw + 16, 9);
    ctx.fillStyle = INK;
    ctx.fillRect(cx - bw / 2 - 6, y(r.first) - 2.5, bw + 12, 5);
    if (hasMiddle) {
      for (const m of r.middle) {
        if (m === null) continue;
        ctx.beginPath();
        ctx.arc(cx, y(m), 6, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
    }
    // the last month's score above the higher of the bar and the tick
    ctx.textAlign = "center";
    ctx.font = `700 22px ${FONT}`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#ffffff";
    ctx.fillStyle = INK;
    const top = Math.min(y(r.last), y(r.first)) - 20;
    ctx.strokeText(num(r.last), cx, top);
    ctx.fillText(num(r.last), cx, top);
    ctx.font = `${r.total ? 700 : 600} 22px ${FONT}`;
    ctx.fillStyle = INK;
    ctx.fillText(fitText(ctx, r.name, slot - 6), cx, plotB + 28);
    ctx.font = `600 20px ${FONT}`;
    ctx.fillStyle = tone;
    ctx.fillText(r.delta === 0 ? "=" : `${r.delta > 0 ? "▲" : "▼"} ${num(Math.abs(r.delta))}`, cx, plotB + 58);
  });

  // legend
  let ly = plotB + 104;
  ctx.textAlign = "left";
  ctx.font = `400 20px ${FONT}`;
  let lx = P;
  const item = (draw: ((x: number) => void) | null, text: string) => {
    const off = draw ? 34 : 0;
    const w = off + ctx.measureText(text).width + 26;
    if (lx > P && lx + w > W - P) {
      lx = P;
      ly += 32;
    }
    draw?.(lx);
    ctx.fillStyle = MUTED;
    ctx.textAlign = "left";
    ctx.fillText(text, lx + off, ly);
    lx += w;
  };
  item((x) => ((ctx.fillStyle = DOWN), ctx.fillRect(x, ly - 9, 24, 18)), "ลดลง");
  item((x) => ((ctx.fillStyle = UP), ctx.fillRect(x, ly - 9, 24, 18)), "เพิ่มขึ้น");
  item((x) => ((ctx.fillStyle = SAME), ctx.fillRect(x, ly - 9, 24, 18)), "เท่าเดิม");
  item((x) => ((ctx.fillStyle = INK), ctx.fillRect(x, ly - 3, 28, 6)), `ขีดหนา = ${first}`);
  item(null, `แท่ง = ${last} เริ่มนับจาก 0`);
  if (hasMiddle) item((x) => ((ctx.beginPath(), ctx.arc(x + 12, ly, 6, 0, Math.PI * 2), (ctx.fillStyle = "#ffffff"), ctx.fill(), (ctx.lineWidth = 3), (ctx.strokeStyle = INK), ctx.stroke())), "วงกลม = เดือนระหว่างทาง");
  item(null, "▲ ▼ = คะแนนที่เปลี่ยน (จุด)");

  ly += 44;
  ctx.fillStyle = MUTED;
  ctx.font = `400 20px ${FONT}`;
  for (const n of notes) {
    ctx.textAlign = "left";
    ctx.fillText(n, P, ly);
    ly += 32;
  }
  ly += 8;
  ctx.fillStyle = GRID;
  ctx.fillRect(P, ly, W - P * 2, 1);
  ctx.fillStyle = MUTED;
  ctx.textAlign = "left";
  ctx.fillText(`ทำเมื่อ ${madeOn} โดย HR`, P, ly + 26);
  ctx.textAlign = "right";
  ctx.fillText("ข้อมูลภายในบริษัท", W - P, ly + 26);
  // The height above is an upper bound (the legend wraps to one to three lines); cut the picture where the footer ends.
  const usedH = Math.min(H, Math.ceil(ly + 26 + P));
  if (usedH < H) {
    const trimmed = document.createElement("canvas");
    trimmed.width = W * SCALE;
    trimmed.height = usedH * SCALE;
    trimmed.getContext("2d")?.drawImage(canvas, 0, 0);
    return toBlob(trimmed);
  }
  return toBlob(canvas);
}

/** Pictures of the chart: 20 people to a picture, one picture for departments. Empty when fewer than two months are picked. */
export async function exportChartPng(t: ExportTable, madeOn: string): Promise<Blob[]> {
  const { rows, skipped } = chartRows(t);
  if (rows.length === 0) return [];
  const pages = t.format === "person" ? chartPages(rows) : [rows];
  const out: Blob[] = [];
  for (let k = 0; k < pages.length; k++) out.push(await page(t, pages[k]!, k, pages.length, skipped, madeOn));
  return out;
}
