"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, CircleDashed, CirclePause, Copy, KeyRound, Link2, Search, UserRoundCog, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InviteDialog, type InviteTarget } from "@/features/employee/invite-dialog";
import { cn } from "@/lib/utils";

import type { ClaimTracking, ClaimTrackingRow } from "./tracking";
import type { ClaimTrackingState } from "./claim-rules";

const LOOK: Record<ClaimTrackingState, { label: string; icon: LucideIcon; tone: string }> = {
  in: { label: "เข้าใช้งานแล้ว", icon: CheckCircle2, tone: "border-success/25 bg-success-muted text-success" },
  claimed: { label: "ขอรหัสแล้ว ยังไม่เข้าระบบ", icon: KeyRound, tone: "border-info/25 bg-info/10 text-info" },
  wait: { label: "ยังไม่เปิดบัญชี", icon: CircleDashed, tone: "border-border bg-surface-muted text-muted-foreground" },
  hold: { label: "พักการตรวจสอบ", icon: CirclePause, tone: "border-warning/25 bg-warning/10 text-warning" },
  hr: { label: "ให้ HR ส่งลิงก์ให้", icon: UserRoundCog, tone: "border-destructive/25 bg-destructive-muted text-destructive" },
};

const FILTERS: { key: "all" | ClaimTrackingState; label: string }[] = [
  { key: "all", label: "ทั้งหมด" },
  { key: "wait", label: "ยังไม่เปิดบัญชี" },
  { key: "claimed", label: "ขอรหัสแล้ว" },
  { key: "in", label: "เข้าใช้งานแล้ว" },
  { key: "hold", label: "พักการตรวจสอบ" },
  { key: "hr", label: "ให้ HR ส่งลิงก์ให้" },
];

function StateBadge({ state, label: wording }: { state: ClaimTrackingState; label?: string }) {
  const { label, icon: Icon, tone } = LOOK[state];
  return (
    <span className={cn("inline-flex items-start gap-1.5 rounded-sm border px-2 py-0.5 text-sm leading-relaxed font-medium", tone)}>
      <Icon className="mt-[0.3em] size-3.5 shrink-0" aria-hidden="true" />
      <span>{wording ?? label}</span>
    </span>
  );
}

async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("คัดลอกไม่ได้ ลองใหม่อีกครั้ง");
  }
}

/** The message HR posts once in the company LINE group. The link is the same for everyone and holds nobody's password. */
export function buildAnnouncement(openUrl: string, helpUrl: string): string {
  return [
    "ขอรับชื่อผู้ใช้และรหัสผ่าน GV One ได้เองแล้ว ไม่ต้องรอ HR ส่งให้ทีละคน",
    "",
    `1. กดลิงก์นี้ ${openUrl}`,
    "2. กรอกชื่อ นามสกุล และชื่อเล่น",
    "3. ระบบส่งชื่อผู้ใช้ รหัสผ่าน ลิงก์เข้าแอป และคลิปสอนกลับมาให้ที่หน้าเดิม",
    "",
    "ชื่อผู้ใช้คือรหัสพนักงานของตัวเอง รหัสผ่านแสดงครั้งเดียว คัดลอกหรือจดไว้ก่อนปิดหน้า เข้าแอปแล้วเปลี่ยนรหัสผ่านเองได้ที่หน้าโปรไฟล์",
    "ถ้าเคยได้รับรหัสจาก HR แต่ยังไม่เคยเข้าระบบ กดลิงก์นี้ได้เลย รหัสใหม่ใช้แทนรหัสเดิม",
    "ถ้าเคยเข้าระบบแล้ว หรือเคยกดขอรหัสจากลิงก์นี้ไปแล้ว ไม่ต้องกดซ้ำ ลืมรหัสผ่านหรือทำรหัสหายให้แจ้ง HR",
    "",
    `ดูคลิปสอนเริ่มใช้งานที่ ${helpUrl}`,
    "",
    "กดจากลิงก์นี้เท่านั้น ไม่ต้องค้นใน Google เพราะจะเจอเว็บอื่นที่ชื่อคล้ายกัน",
    "ถ้าลิงก์เปิดในไลน์ ให้แตะ ⋯ มุมขวาบน แล้วเลือกเปิดในเบราว์เซอร์ (Chrome หรือ Safari) จะติดตั้งไอคอนลงหน้าจอได้",
    "ถ้าเปิดไม่ได้ แจ้ง HR ทางไลน์",
  ].join("\n");
}

export function buildReminder(count: number, openUrl: string): string {
  return `ยังมีเพื่อนร่วมงานอีก ${count} คนที่ยังไม่เปิดบัญชี GV One กดลิงก์ ${openUrl} กรอกชื่อ นามสกุล และชื่อเล่น ระบบส่งชื่อผู้ใช้และรหัสผ่านกลับมาให้ รหัสใหม่ใช้แทนรหัสเดิมที่เคยได้รับ กดจากลิงก์นี้เท่านั้น ไม่ต้องค้นใน Google ถ้าติดปัญหา แจ้ง HR ทางไลน์`;
}

/**
 * HR page for the /open link: how many have opened their account, who is still waiting, and a link to make for anyone
 * who cannot use the public page. Nothing here shows a password; "สร้างลิงก์ตั้งรหัสให้" is the existing one-time link.
 */
export function ClaimTrackingView({ data }: { data: ClaimTracking }) {
  const [filter, setFilter] = useState<"all" | ClaimTrackingState>("all");
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<InviteTarget | null>(null);

  const { counts, rows } = data;
  const total = rows.length;
  const opened = counts.in + counts.claimed;
  const waiting = counts.wait + counts.hold;
  const percent = total ? Math.round((opened / total) * 100) : 0;

  const q = search.trim().toLowerCase();
  const shown = useMemo(
    () => rows.filter((r) => (filter === "all" || r.state === filter) && (!q || `${r.name} ${r.code} ${r.username ?? ""}`.toLowerCase().includes(q))),
    [rows, filter, q],
  );

  function openLink(r: ClaimTrackingRow) {
    setTarget({ id: r.id, name: r.name, code: r.code });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button className="h-11" disabled={waiting === 0} onClick={() => copyText(buildReminder(waiting, data.openUrl), "คัดลอกข้อความเตือนแล้ว")}>
          <Copy className="size-4" aria-hidden="true" />
          คัดลอกข้อความเตือนคนที่ยังไม่เปิด
        </Button>
        <Button variant="outline" className="h-11" onClick={() => copyText(buildAnnouncement(data.openUrl, data.helpUrl), "คัดลอกข้อความประกาศแล้ว")}>
          <Link2 className="size-4" aria-hidden="true" />
          คัดลอกข้อความประกาศครั้งแรก
        </Button>
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">ส่งข้อความเข้ากลุ่มไลน์บริษัทครั้งเดียว ไม่ต้องส่งทีละคน ลิงก์เป็นแบบเดียวกันทุกคนและไม่มีรหัสผ่านของใคร</p>
      <p className="text-sm leading-relaxed">
        ลิงก์ที่จะส่ง <span className="font-semibold break-all">{data.openUrl}</span> เปิดดูก่อนส่งว่าเข้าได้
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="gv-lg-card px-4 py-3">
          <p className="text-[28px] leading-snug font-semibold tabular-nums">
            {opened}
            <span className="ml-1.5 text-base font-normal text-muted-foreground">จาก {total} คน</span>
          </p>
          <div className="text-sm leading-relaxed">
            <StateBadge state="in" label="เปิดบัญชีแล้ว" />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">ในนี้ขอรหัสแล้วแต่ยังไม่เข้าระบบ {counts.claimed} คน</p>
        </div>
        <div className="gv-lg-card px-4 py-3">
          <p className="text-[28px] leading-snug font-semibold tabular-nums">{waiting}</p>
          <div className="text-sm leading-relaxed">
            <StateBadge state="wait" />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">ในนี้พักการตรวจสอบ {counts.hold} คน</p>
        </div>
        <div className="gv-lg-card px-4 py-3">
          <p className="text-[28px] leading-snug font-semibold tabular-nums">{counts.hr}</p>
          <div className="text-sm leading-relaxed">
            <StateBadge state="hr" />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">ไม่มีบัญชี มีสิทธิ์สูงกว่าพนักงาน หรือเปิดยืนยันสองขั้นตอน</p>
        </div>
      </div>

      <div
        role="progressbar"
        aria-label="สัดส่วนคนที่เปิดบัญชีแล้ว"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 overflow-hidden rounded-full bg-surface-muted"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative lg:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาชื่อหรือรหัสพนักงาน"
            aria-label="ค้นหาชื่อหรือรหัสพนักงาน"
            className="h-11 pl-9"
          />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="กรองตามสถานะ">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                "h-11 shrink-0 rounded-full border px-4 text-sm font-medium transition-colors",
                filter === f.key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-accent",
              )}
            >
              {f.label} {f.key === "all" ? total : counts[f.key]}
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <EmptyState title="ไม่พบรายการที่ตรงกับตัวกรอง" description="ลองเปลี่ยนสถานะ หรือค้นหาด้วยชื่ออื่น" />
      ) : (
        <div className="gv-lg-card overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-sm">ชื่อ</TableHead>
                <TableHead className="text-sm">ชื่อผู้ใช้</TableHead>
                <TableHead className="text-sm">สถานะ</TableHead>
                <TableHead className="text-sm">เวลา</TableHead>
                <TableHead className="text-sm">จัดการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="text-sm leading-relaxed whitespace-normal">{r.name}</TableCell>
                  <TableCell className="text-sm tabular-nums">{r.username ?? "-"}</TableCell>
                  <TableCell className="whitespace-normal">
                    <StateBadge state={r.state} />
                  </TableCell>
                  <TableCell className="text-sm whitespace-normal tabular-nums">{r.when}</TableCell>
                  <TableCell>
                    {r.state === "in" ? null : (
                      <Button variant="outline" className="h-11" onClick={() => openLink(r)}>
                        สร้างลิงก์ตั้งรหัสให้
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-sm leading-relaxed text-muted-foreground">ลิงก์ตั้งรหัสใช้ได้ครั้งเดียว ส่งให้คนนั้นคนเดียว ลิงก์เดิมของคนนั้นจะใช้ไม่ได้อีก</p>

      <InviteDialog open={!!target} onOpenChange={(o) => !o && setTarget(null)} employee={target} mode="regenerate" confirmFirst />
    </div>
  );
}