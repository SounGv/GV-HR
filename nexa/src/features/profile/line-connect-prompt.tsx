"use client";

import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useLineStatus, useMyProfile } from "./hooks";

const SNOOZE_KEY = "gv-line-prompt-until";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

/** Home-page card asking a signed-in employee to connect LINE. "ไว้ทีหลัง" hides it for 7 days; connecting removes it. */
export function LineConnectPrompt() {
  const profile = useMyProfile();
  const status = useLineStatus();
  const [snoozed, setSnoozed] = useState(true); // hidden until localStorage is read, so it never flashes

  useEffect(() => {
    const until = Number(localStorage.getItem(SNOOZE_KEY) ?? 0);
    setSnoozed(until > Date.now());
  }, []);

  const me = profile.data?.data;
  if (!me || me.lineUserId || !status.data?.data.loginEnabled || snoozed) return null;

  return (
    <Card className="gap-3 p-4">
      <div>
        <p className="text-base font-semibold text-foreground">เชื่อมต่อ LINE ของคุณ</p>
        <p className="text-sm text-muted-foreground">รับประกาศ นัดประชุม และแจ้งประเมินทาง LINE ใช้เวลาไม่ถึงนาที</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href="/api/profile/line/login"
          className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-[#06C755] px-4 text-base font-semibold text-white hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#06C755]"
        >
          <MessageCircle className="size-4" aria-hidden="true" />
          เชื่อมต่อ LINE
        </a>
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
