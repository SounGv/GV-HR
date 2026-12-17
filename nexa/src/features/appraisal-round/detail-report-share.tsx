"use client";

import { useMemo, useState } from "react";
import { Copy, ImageDown, MessageCircle, Send } from "lucide-react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { lineShareUrl, summaryText } from "./detail-report-share-rules";
import type { DetailOverview } from "./detail-report-types";

/**
 * "ส่งสรุป": the numbers on this page as a short message, to copy or to send into a LINE chat (docs/mockups/appraisal-report-v2.html).
 * Every figure is one already on the page. LINE's share link takes text only, so a picture goes through "บันทึกเป็นรูป"
 * (the existing export) and is attached in the chat by hand. People are not named here: the list is teams only.
 */
export function ShareSummary({ data, group, onPicture }: { data: DetailOverview; group: string; onPicture: () => void }) {
  const [open, setOpen] = useState(false);
  const [showPercent, setShowPercent] = useState(true);
  const [showDelta, setShowDelta] = useState(true);
  const last = data.history.rounds[data.history.rounds.length - 1]?.label;
  const text = useMemo(() => {
    const scores = data.people.map((p) => p.total);
    const avg = scores.length ? scores.reduce((s, v) => s + v, 0) / scores.length : null;
    const deltas = data.people.map((p) => p.delta).filter((v): v is number => v !== null);
    const avgDelta = deltas.length ? deltas.reduce((s, v) => s + v, 0) / deltas.length : null;
    // The figures are those of the chosen round (the last of the history), so the heading names that round, never the whole history.
    const period = last ?? data.roundName;
    return summaryText({
      title: `สรุปประเมิน ${period} · ${group}`,
      avg,
      avgDelta,
      progress: data.progress,
      rows: data.teams.map((t) => ({ label: t.department, value: t.avg, delta: t.delta })),
      showPercent,
      showDelta,
    });
  }, [data, group, last, showPercent, showDelta]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("คัดลอกแล้ว");
    } catch {
      toast.error("คัดลอกไม่ได้ ลองเลือกข้อความแล้วคัดลอกเอง");
    }
  };

  return (
    <>
      <Button variant="outline" className="h-11 md:h-9 print:hidden" onClick={() => setOpen(true)}>
        <Send className="size-4" aria-hidden="true" /> ส่งสรุป
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>ส่งสรุป</SheetTitle>
            <SheetDescription>ข้อความตัวเลขของหน้านี้ ส่งต่อเข้าแชต LINE หรือคัดลอกไปวางที่อื่นได้ ไม่มีชื่อรายคน</SheetDescription>
          </SheetHeader>
          <div className="space-y-4 px-4 pb-4">
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <label className="flex min-h-11 items-center gap-2 text-sm md:min-h-9">
                <input type="checkbox" className="size-5" checked={showPercent} onChange={(e) => setShowPercent(e.target.checked)} /> แสดง %
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm md:min-h-9">
                <input type="checkbox" className="size-5" checked={showDelta} onChange={(e) => setShowDelta(e.target.checked)} /> แสดงผลต่างจากรอบก่อน
              </label>
            </div>
            <pre aria-label="ตัวอย่างข้อความที่จะส่ง" className="max-h-72 overflow-auto rounded-md border border-border bg-surface-muted p-3 font-sans text-sm leading-relaxed whitespace-pre-wrap">{text}</pre>
            <div className="flex flex-wrap gap-2">
              <Button className="h-11 md:h-9" onClick={copy}>
                <Copy className="size-4" aria-hidden="true" /> คัดลอก
              </Button>
              <a href={lineShareUrl(text)} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", className: "h-11 md:h-9" })}>
                <MessageCircle className="size-4" aria-hidden="true" /> ส่งเข้า LINE
              </a>
              <Button
                variant="outline"
                className="h-11 md:h-9"
                onClick={() => {
                  setOpen(false);
                  onPicture();
                }}
              >
                <ImageDown className="size-4" aria-hidden="true" /> บันทึกเป็นรูป
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">ลิงก์ LINE แนบรูปให้อัตโนมัติไม่ได้ ถ้าจะส่งเป็นกราฟ ให้กด บันทึกเป็นรูป ก่อน แล้วแนบรูปในแชตเอง ผู้ที่ได้รับข้อความควรเป็นผู้ที่มีสิทธิ์เห็นผลประเมิน</p>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
