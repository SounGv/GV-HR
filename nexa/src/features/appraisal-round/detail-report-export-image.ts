import { pageRows, percentText, type ExportBand, type ExportRow, type ExportTable } from "./detail-report-export-rules";

/**
 * Draws the export table as a picture (for the LINE group) with the canvas, so no library is needed and the Thai text uses the same
 * font as the page. The picture is always white and light, whatever theme the page is in, and two pixels per point so it stays sharp
 * when a phone zooms it.
 */

export const EXPORT_CELL: Record<ExportBand, string> = { good: "#dff1e6", ok: "#ffdcb5", watch: "#f6bdbd" };
/**
 * The status word of a row. Below 80 reads ช่วยพัฒนา, not ควรดู (owner, 4 Dec 2026): the pictures go to the company group, so the
 * word asks the managers to help instead of marking the person. The full request is LOW_NOTE, printed once under the legend.
 */
export const EXPORT_WORD: Record<ExportBand, string> = { good: "✓ ดี", ok: "ปกติ", watch: "! ช่วยพัฒนา" };
/** The owner's words for the people under 80, once per picture (and in the preview and print), only when someone is under 80. */
export const LOW_NOTE = "หัวหน้าช่วยดูแลและพัฒนาผู้ที่มีคะแนนต่ำให้ดีขึ้น";
/** Whether a table has anyone (or any team) under 80 in its status column, so LOW_NOTE is worth printing. */
export const hasLow = (t: ExportTable): boolean => t.rows.some((r) => !r.total && r.band === "watch");
export const bandOfScore = (v: number): ExportBand => (v >= 90 ? "good" : v >= 80 ? "ok" : "watch");
export const showNum = (v: number | null) => (v === null ? "-" : Number.isInteger(v) ? String(v) : v.toFixed(1));
export const changeText = (d: number | null) =>
  d === null ? "-" : d === 0 ? "เท่าเดิม" : `${d > 0 ? "▲ เพิ่ม" : "▼ ลด"} ${showNum(Math.abs(d))} จุด`;

const FONT = '"Leelawadee UI","Noto Sans Thai",Roboto,sans-serif';
const INK = "#212529";
const MUTED = "#5f6b7a";
const NAVY = "#0d47a1";
const HEAD_BLUE = "#1976d2";
const LINE = "#e3e7ec";
const SCALE = 2;
const PAD = 40;
const ROW = 66;
const HEAD = 70;

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("สร้างรูปภาพไม่สำเร็จ"))), "image/png"));

/** People per picture: about the 40 to 45 rows HR fits in one LINE picture, so names stay readable when a phone opens it. */
export const PEOPLE_PER_PICTURE = 45;

/**
 * The person format drawn like HR's monthly group picture (ประเมินเดือน…): a blue header row, No. | ชื่อเล่น | จำนวนผู้ประเมิน
 * (one month) | a percent column per month with the band colour, one compact line per person. Long lists become several pictures.
 */
async function personPictures(t: ExportTable, madeOn: string): Promise<Blob[]> {
  const pages = pageRows(t.rows, PEOPLE_PER_PICTURE);
  const ROWH = 46;
  const HEADH = 58;
  const P = 32;
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) throw new Error("เบราว์เซอร์นี้สร้างรูปภาพไม่ได้");
  probe.font = `700 24px ${FONT}`;
  const nameW = Math.max(220, Math.ceil(Math.max(0, ...[t.nameHead, ...t.rows.map((r) => r.name)].map((s) => probe.measureText(s).width))) + 28);
  const cols: { key: string; w: number; head: string }[] = [{ key: "rank", w: 70, head: "No." }, { key: "name", w: nameW, head: t.nameHead }];
  if (t.showRaters) cols.push({ key: "raters", w: 150, head: "จำนวนผู้ประเมิน" });
  t.monthLabels.forEach((l, i) => cols.push({ key: `m${i}`, w: 150, head: l }));
  if (t.showAverage) cols.push({ key: "avg", w: 140, head: "เฉลี่ย" });
  if (t.showChange) cols.push({ key: "chg", w: 160, head: "ขึ้นลง" });
  // The band of the latest month as a word, so ดี and ปกติ are not told apart by colour alone.
  cols.push({ key: "status", w: 156, head: "สถานะ" });
  const inner = cols.reduce((s, c) => s + c.w, 0);
  const W = Math.max(720, inner + P * 2);
  const out: Blob[] = [];

  // The legend goes onto a second line when the picture is narrow (one or two months) instead of running off the edge.
  probe.font = `400 20px ${FONT}`;
  const legend: { band: ExportBand | null; text: string; x: number; line: number }[] = [];
  let lx = P;
  let line = 0;
  for (const [band, text] of [["good", "ดี 90% ขึ้นไป"], ["ok", "ปกติ 80% ถึง 89%"], ["watch", "ช่วยพัฒนา ต่ำกว่า 80% (มี !)"], [null, "- ยังไม่มีคะแนนเดือนนั้น"]] as const) {
    const w = (band ? 34 : 0) + probe.measureText(text).width;
    if (lx > P && lx + w > W - P) {
      line++;
      lx = P;
    }
    legend.push({ band, text, x: lx, line });
    lx += w + 26;
  }
  const extraLegend = line * 30;

  for (let pg = 0; pg < pages.length; pg++) {
    const rows = pages[pg]!;
    // LOW_NOTE takes a line of its own under the legend, on a picture that has someone under 80.
    const low = rows.some((r) => !r.total && r.band === "watch");
    const extraLines = extraLegend + (low ? 34 : 0);
    const H =P + 104 + HEADH + rows.length * ROWH + 136 + extraLines;
    const canvas = document.createElement("canvas");
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("เบราว์เซอร์นี้สร้างรูปภาพไม่ได้");
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = "middle";

    // title
    ctx.textAlign = "left";
    ctx.fillStyle = INK;
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText(t.title, P, P + 22);
    ctx.fillStyle = MUTED;
    ctx.font = `400 22px ${FONT}`;
    ctx.fillText(t.subtitle, P, P + 64);
    if (pages.length > 1) {
      ctx.textAlign = "right";
      ctx.font = `600 22px ${FONT}`;
      ctx.fillText(`รูป ${pg + 1} จาก ${pages.length}`, W - P, P + 22);
    }

    // blue header row, as in HR's sheet
    let y = P + 96;
    ctx.fillStyle = HEAD_BLUE;
    ctx.fillRect(P, y, inner, HEADH);
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 22px ${FONT}`;
    let x = P;
    for (const c of cols) {
      ctx.textAlign = c.key === "name" ? "left" : "center";
      ctx.fillText(c.head, c.key === "name" ? x + 12 : x + c.w / 2, y + HEADH / 2);
      x += c.w;
    }
    y += HEADH;

    for (const r of rows) {
      if (r.total) {
        ctx.fillStyle = "#f4f6f9";
        ctx.fillRect(P, y, inner, ROWH);
        ctx.fillStyle = INK;
        ctx.fillRect(P, y, inner, 2);
      }
      let cx = P;
      for (const c of cols) {
        const mid = y + ROWH / 2;
        if (c.key === "rank") {
          ctx.textAlign = "center";
          ctx.fillStyle = MUTED;
          ctx.font = `400 22px ${FONT}`;
          ctx.fillText(r.rank === null ? "" : String(r.rank), cx + c.w / 2, mid);
        } else if (c.key === "name") {
          ctx.textAlign = "left";
          ctx.fillStyle = INK;
          ctx.font = `${r.total ? 700 : 600} 24px ${FONT}`;
          ctx.fillText(r.name, cx + 12, mid);
        } else if (c.key === "raters") {
          ctx.textAlign = "center";
          ctx.fillStyle = INK;
          ctx.font = `400 22px ${FONT}`;
          ctx.fillText(r.raters === null ? "-" : String(r.raters), cx + c.w / 2, mid);
        } else if (c.key.startsWith("m")) {
          const v = r.values[Number(c.key.slice(1))] ?? null;
          if (v !== null) {
            ctx.fillStyle = EXPORT_CELL[bandOfScore(v)];
            ctx.fillRect(cx + 2, y + 2, c.w - 4, ROWH - 4);
          }
          ctx.textAlign = "center";
          ctx.fillStyle = INK;
          ctx.font = `700 24px ${FONT}`;
          ctx.fillText(`${percentText(v)}${v !== null && v < 80 ? " !" : ""}`, cx + c.w / 2, mid);
        } else if (c.key === "avg") {
          ctx.textAlign = "center";
          ctx.fillStyle = "#34414f";
          ctx.font = `400 22px ${FONT}`;
          ctx.fillText(percentText(r.average), cx + c.w / 2, mid);
        } else if (c.key === "chg") {
          ctx.textAlign = "center";
          ctx.fillStyle = r.change === null || r.change === 0 ? MUTED : r.change > 0 ? "#1f6b3b" : "#a52121";
          ctx.font = `500 21px ${FONT}`;
          ctx.fillText(changeText(r.change), cx + c.w / 2, mid);
        } else {
          ctx.textAlign = "center";
          ctx.fillStyle = INK;
          ctx.font = `600 22px ${FONT}`;
          ctx.fillText(r.total ? "" : r.band ? EXPORT_WORD[r.band] : "-", cx + c.w / 2, mid);
        }
        cx += c.w;
      }
      if (!r.total) {
        ctx.fillStyle = LINE;
        ctx.fillRect(P, y + ROWH - 1, inner, 1);
      }
      y += ROWH;
    }

    // legend and footer
    y += 26;
    ctx.textAlign = "left";
    ctx.font = `400 20px ${FONT}`;
    for (const it of legend) {
      const ly = y + it.line * 30;
      if (it.band) {
        ctx.fillStyle = EXPORT_CELL[it.band];
        ctx.fillRect(it.x, ly - 9, 26, 18);
      }
      ctx.fillStyle = MUTED;
      ctx.fillText(it.text, it.band ? it.x + 34 : it.x, ly);
    }
    if (low) {
      ctx.fillStyle = INK;
      ctx.font = `600 20px ${FONT}`;
      ctx.fillText(LOW_NOTE, P, y + (line + 1) * 30 + 4);
      ctx.font = `400 20px ${FONT}`;
    }
    y += 30 + extraLines;
    ctx.fillStyle = LINE;
    ctx.fillRect(P, y, W - P * 2, 1);
    ctx.fillStyle = MUTED;
    ctx.font = `400 20px ${FONT}`;
    ctx.fillText(`ทำเมื่อ ${madeOn} โดย HR`, P, y + 26);
    ctx.textAlign = "right";
    ctx.fillText("ข้อมูลภายในบริษัท", W - P, y + 26);
    out.push(await toBlob(canvas));
  }
  return out;
}

/** One picture for the team format, one or more for the person format (see PEOPLE_PER_PICTURE). */
export async function exportPng(t: ExportTable, madeOn: string): Promise<Blob[]> {
  if (t.format === "person") return personPictures(t, madeOn);
  return [await teamPicture(t, madeOn)];
}

async function teamPicture(t: ExportTable, madeOn: string): Promise<Blob> {
  const hasRank = t.rows.some((r) => r.rank !== null);
  const cols: { w: number; key: string }[] = [];
  if (hasRank) cols.push({ w: 64, key: "rank" });
  cols.push({ w: 300, key: "name" });
  t.monthLabels.forEach((_, i) => cols.push({ w: 124, key: `m${i}` }));
  if (t.showAverage) cols.push({ w: 112, key: "avg" });
  if (t.showChange) cols.push({ w: 170, key: "chg" });
  cols.push({ w: 160, key: "status" });
  const inner = cols.reduce((s, c) => s + c.w, 0);
  const W = Math.max(900, inner + PAD * 2);
  const notes = t.notes.length;
  const low = hasLow(t);
  const H = PAD + 150 + HEAD + t.rows.length * ROW + 40 + notes * 34 + 120 + (low ? 34 : 0);

  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("เบราว์เซอร์นี้สร้างรูปภาพไม่ได้");
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "middle";

  // header
  ctx.fillStyle = NAVY;
  pill(ctx, PAD, PAD, 112, 40, 8);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 24px ${FONT}`;
  ctx.textAlign = "center";
  ctx.fillText("GV One", PAD + 56, PAD + 21);
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = `700 40px ${FONT}`;
  ctx.fillText(t.title, PAD, PAD + 84);
  ctx.fillStyle = MUTED;
  ctx.font = `400 26px ${FONT}`;
  ctx.fillText(t.subtitle, PAD, PAD + 126);
  ctx.fillStyle = NAVY;
  ctx.fillRect(PAD, PAD + 148, W - PAD * 2, 4);

  // table head
  let y = PAD + 164;
  const head = (c: { w: number; key: string }) => (c.key === "rank" ? "ที่" : c.key === "name" ? (t.rows.some((r) => r.rank !== null) ? "ชื่อ" : "แผนก") : c.key === "avg" ? "เฉลี่ย" : c.key === "chg" ? "ขึ้นลง" : c.key === "status" ? "สถานะ" : t.monthLabels[Number(c.key.slice(1))] ?? "");
  ctx.fillStyle = MUTED;
  ctx.font = `600 22px ${FONT}`;
  let x = PAD;
  for (const c of cols) {
    ctx.textAlign = c.key === "name" ? "left" : "center";
    ctx.fillText(head(c), c.key === "name" ? x + 6 : x + c.w / 2, y + HEAD / 2);
    x += c.w;
  }
  ctx.fillStyle = "#cfd6de";
  ctx.fillRect(PAD, y + HEAD - 2, inner, 2);
  y += HEAD;

  const cell = (r: ExportRow, c: { w: number; key: string }, cx: number) => {
    if (c.key === "rank") {
      ctx.fillStyle = MUTED;
      ctx.font = `400 22px ${FONT}`;
      ctx.textAlign = "center";
      ctx.fillText(r.rank === null ? "" : String(r.rank), cx + c.w / 2, y + ROW / 2);
    } else if (c.key === "name") {
      ctx.textAlign = "left";
      ctx.fillStyle = INK;
      ctx.font = `${r.total ? 700 : 600} 28px ${FONT}`;
      ctx.fillText(r.name, cx + 6, y + ROW / 2 - 11);
      ctx.fillStyle = MUTED;
      ctx.font = `400 21px ${FONT}`;
      ctx.fillText(r.sub, cx + 6, y + ROW / 2 + 17);
    } else if (c.key.startsWith("m")) {
      const v = r.values[Number(c.key.slice(1))] ?? null;
      if (v !== null) {
        ctx.fillStyle = EXPORT_CELL[bandOfScore(v)];
        ctx.fillRect(cx + 2, y + 2, c.w - 4, ROW - 4);
      }
      ctx.fillStyle = INK;
      ctx.font = `700 30px ${FONT}`;
      ctx.textAlign = "center";
      ctx.fillText(`${showNum(v)}${v !== null && v < 80 ? " !" : ""}`, cx + c.w / 2, y + ROW / 2);
    } else if (c.key === "avg") {
      ctx.fillStyle = "#34414f";
      ctx.font = `400 28px ${FONT}`;
      ctx.textAlign = "center";
      ctx.fillText(showNum(r.average), cx + c.w / 2, y + ROW / 2);
    } else if (c.key === "chg") {
      ctx.fillStyle = r.change === null || r.change === 0 ? MUTED : r.change > 0 ? "#1f6b3b" : "#a52121";
      ctx.font = `500 23px ${FONT}`;
      ctx.textAlign = "center";
      ctx.fillText(changeText(r.change), cx + c.w / 2, y + ROW / 2);
    } else {
      ctx.fillStyle = INK;
      ctx.font = `600 23px ${FONT}`;
      ctx.textAlign = "center";
      ctx.fillText(r.band ? EXPORT_WORD[r.band] : "-", cx + c.w / 2, y + ROW / 2);
    }
  };

  for (const r of t.rows) {
    if (r.total) {
      ctx.fillStyle = "#f4f6f9";
      ctx.fillRect(PAD, y, inner, ROW);
      ctx.fillStyle = INK;
      ctx.fillRect(PAD, y, inner, 2);
    }
    let cx = PAD;
    for (const c of cols) {
      cell(r, c, cx);
      cx += c.w;
    }
    if (!r.total) {
      ctx.fillStyle = LINE;
      ctx.fillRect(PAD, y + ROW - 1, inner, 1);
    }
    y += ROW;
  }

  // notes, legend, footer
  y += 22;
  ctx.textAlign = "left";
  ctx.fillStyle = MUTED;
  ctx.font = `400 22px ${FONT}`;
  for (const n of t.notes) {
    ctx.fillText(n, PAD, y + 12);
    y += 34;
  }
  y += 14;
  let lx = PAD;
  for (const [band, text] of [["good", "ดี 90 ขึ้นไป"], ["ok", "ปกติ 80 ถึง 89"], ["watch", "ช่วยพัฒนา ต่ำกว่า 80 (มีเครื่องหมาย !)"]] as const) {
    ctx.fillStyle = EXPORT_CELL[band];
    ctx.fillRect(lx, y, 26, 18);
    ctx.fillStyle = MUTED;
    ctx.font = `400 21px ${FONT}`;
    ctx.fillText(text, lx + 36, y + 10);
    lx += 36 + ctx.measureText(text).width + 30;
  }
  if (low) {
    y += 34;
    ctx.fillStyle = INK;
    ctx.font = `600 21px ${FONT}`;
    ctx.fillText(LOW_NOTE, PAD, y + 10);
  }
  y += 44;
  ctx.fillStyle = LINE;
  ctx.fillRect(PAD, y, W - PAD * 2, 1);
  ctx.fillStyle = MUTED;
  ctx.font = `400 21px ${FONT}`;
  ctx.fillText(`ทำเมื่อ ${madeOn} โดย HR`, PAD, y + 30);
  ctx.textAlign = "right";
  ctx.fillText("ข้อมูลภายในบริษัท ส่งต่อเฉพาะผู้ที่เกี่ยวข้อง", W - PAD, y + 30);

  return await toBlob(canvas);
}
