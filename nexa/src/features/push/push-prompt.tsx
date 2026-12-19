"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePush } from "./use-push";

const SNOOZE_KEY = "gv-push-prompt-until";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

/** Home-page card asking to switch phone notifications on. Shown only when this device can do it and has not decided. */
export function PushPrompt() {
  const push = usePush();
  const [snoozed, setSnoozed] = useState(true); // hidden until localStorage is read, so it never flashes

  useEffect(() => {
    setSnoozed(Number(localStorage.getItem(SNOOZE_KEY) ?? 0) > Date.now());
  }, []);

  if (push.state !== "ready" || snoozed) return null;

  return (
    <Card className="gap-3 p-4">
      <div>
        <p className="text-base font-semibold text-foreground">เปิดแจ้งเตือนบนมือถือเครื่องนี้</p>
        <p className="text-sm text-muted-foreground">รู้ทันทีเมื่อมีคำขอรออนุมัติ ผลอนุมัติ และประกาศจาก HR แม้ปิดแอปอยู่</p>
      </div>
      {push.error ? <p className="text-sm text-destructive">{push.error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-12" disabled={push.busy} onClick={() => void push.enable()}>
          <Bell className="size-4" aria-hidden="true" />
          เปิดการแจ้งเตือน
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-12"
          onClick={() => {
            localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS));
            setSnoozed(true);
          }}
        >
          ไว้ทีหลัง
        </Button>
      </div>
    </Card>
  );
}
