"use client";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { PUSH_GROUPS, PUSH_GROUP_LABEL, type PushGroup } from "./groups";
import { usePush } from "./use-push";

/** Profile section: switch phone notifications on or off for this device, and choose which kinds. */
export function PushSettings() {
  const push = usePush();

  if (push.state === "loading") return <p className="text-sm text-muted-foreground">กำลังตรวจสอบ…</p>;
  if (push.state === "off-server") {
    return <p className="text-sm text-muted-foreground">ระบบแจ้งเตือนบนมือถือยังไม่เปิดใช้งาน ติดต่อผู้ดูแลระบบ</p>;
  }
  if (push.state === "needs-install") {
    return (
      <p className="rounded-lg bg-warning-muted px-3 py-2 text-sm text-warning">
        บน iPhone ต้องติดตั้งแอปลงหน้าจอหลักก่อน (Safari แตะปุ่มแชร์ แล้วเลือก เพิ่มไปยังหน้าจอโฮม) จากนั้นเปิดแอปจากไอคอนแล้วกลับมาที่หน้านี้
      </p>
    );
  }
  if (push.state === "unsupported") {
    return <p className="text-sm text-muted-foreground">เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือนบนมือถือ ลองใช้ Chrome หรือติดตั้งแอปลงหน้าจอ</p>;
  }
  if (push.state === "blocked") {
    return (
      <p className="rounded-lg bg-warning-muted px-3 py-2 text-sm text-warning">
        การแจ้งเตือนถูกปิดในตั้งค่าเบราว์เซอร์ ต้องไปเปิดที่ตั้งค่าไซต์ของเบราว์เซอร์ก่อน แล้วกลับมากดเปิดอีกครั้ง
      </p>
    );
  }
  if (push.state === "ready") {
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">รับแจ้งเตือนบนมือถือเครื่องนี้ แม้ปิดแอปอยู่</p>
        {push.error ? <p className="text-sm text-destructive">{push.error}</p> : null}
        <Button type="button" className="min-h-12" disabled={push.busy} onClick={() => void push.enable()}>
          เปิดการแจ้งเตือน
        </Button>
      </div>
    );
  }

  const muted = new Set<PushGroup>(push.mutedGroups);
  const toggle = (g: PushGroup, on: boolean) => {
    const next = new Set(muted);
    if (on) next.delete(g);
    else next.add(g);
    void push.setMuted([...next]);
  };

  return (
    <div className="space-y-3">
      <p className="rounded-lg bg-success-muted px-3 py-2 text-sm text-success">เปิดแจ้งเตือนบนเครื่องนี้แล้ว</p>
      <ul className="divide-y divide-border">
        {PUSH_GROUPS.map((g) => (
          <li key={g} className="flex min-h-12 items-center justify-between gap-3 py-2">
            <span id={`push-${g}`} className="text-sm text-foreground">{PUSH_GROUP_LABEL[g]}</span>
            <Switch aria-labelledby={`push-${g}`} checked={!muted.has(g)} onCheckedChange={(v) => toggle(g, v)} />
          </li>
        ))}
      </ul>
      {push.error ? <p className="text-sm text-destructive">{push.error}</p> : null}
      <Button type="button" variant="outline" className="min-h-12" disabled={push.busy} onClick={() => void push.disable()}>
        ปิดแจ้งเตือนบนเครื่องนี้
      </Button>
    </div>
  );
}
