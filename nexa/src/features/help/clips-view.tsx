"use client";

import { useState } from "react";
import { ExternalLink, Play, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/states";

import { TRAINING_CLIPS, clipDriveUrl, clipEmbedUrl } from "./clips";

/**
 * The training clip list. One card per clip; "ดูคลิป" opens the player right under that card, so a phone user never leaves the page.
 * The clips are portrait (made on a phone), so the player is a tall box sized to the screen height rather than a 16:9 strip.
 */
export function ClipsView() {
  const [openId, setOpenId] = useState<string | null>(null);

  if (TRAINING_CLIPS.length === 0) {
    return <EmptyState title="ยังไม่มีคลิปสอนใช้งาน" description="เมื่อ HR เพิ่มคลิป จะแสดงที่หน้านี้" />;
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {TRAINING_CLIPS.map((clip) => {
        const open = openId === clip.id;
        return (
          <li key={clip.id} className={open ? "sm:col-span-2" : undefined}>
            <article className="flex h-full flex-col gap-3 rounded-lg border border-border bg-card p-5">
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-bold text-secondary-foreground">{clip.who}</span>
                <span className="tabular-nums">{clip.duration}</span>
              </div>
              <h2 className="text-lg font-bold leading-[1.4] text-foreground">{clip.title}</h2>
              <p className="text-base leading-[1.65] text-muted-foreground sm:text-sm">{clip.summary}</p>

              {open && (
                <div className="space-y-3">
                  <div className="mx-auto aspect-[9/16] h-[min(75vh,720px)] max-w-full overflow-hidden rounded-lg border border-border bg-muted">
                    <iframe
                      src={clipEmbedUrl(clip.driveId)}
                      title={clip.title}
                      allow="autoplay; fullscreen"
                      allowFullScreen
                      className="size-full"
                    />
                  </div>
                  <p className="text-center text-sm leading-[1.65] text-muted-foreground">
                    เล่นไม่ได้{" "}
                    <a
                      href={clipDriveUrl(clip.driveId)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary underline-offset-2 hover:underline"
                    >
                      เปิดคลิปในไดรฟ์
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                  </p>
                </div>
              )}

              <div className="mt-auto pt-1">
                <Button
                  type="button"
                  variant={open ? "outline" : "default"}
                  onClick={() => setOpenId(open ? null : clip.id)}
                  aria-expanded={open}
                >
                  {open ? <X className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
                  {open ? "ปิดคลิป" : "ดูคลิป"}
                </Button>
              </div>
            </article>
          </li>
        );
      })}
    </ul>
  );
}
