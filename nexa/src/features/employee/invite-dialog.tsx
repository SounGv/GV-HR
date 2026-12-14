"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, CheckCircle2, Clock, Copy, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api/client";
import { formatDate } from "@/lib/format";

import { useCreateInvite } from "./hooks";
import type { InviteResult } from "./invite-types";

export interface InviteTarget {
  id: string;
  /** Name as shown on screens: "ชื่อ นามสกุล (ชื่อเล่น)". */
  name: string;
  code?: string | null;
  department?: string | null;
}

export interface InviteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: InviteTarget | null;
  /** "created": right after adding the person. "regenerate": from the list, a link is made (again) for an existing person. */
  mode: "created" | "regenerate";
  /** Ask before making the link, because the one that is waiting stops working (PENDING rows). */
  confirmFirst?: boolean;
  /** Footer "ไปหน้าพนักงาน". The caller closes the dialog (clears its target) and navigates. */
  onViewEmployee?: (employeeId: string) => void;
}

/** Writes to the clipboard; if the browser refuses, selects the field and tries the old copy command. */
async function copyToClipboard(text: string, field: HTMLInputElement | HTMLTextAreaElement | null): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the selection fallback
  }
  if (field) {
    try {
      field.focus();
      field.select();
      if (document.execCommand("copy")) return true;
    } catch {
      // the field stays selected so the person can copy by hand
    }
  }
  return false;
}

function firstWord(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

function daysLeft(expiresAt: string, now: number) {
  return Math.ceil((new Date(expiresAt).getTime() - now) / 86_400_000);
}

/** The message HR pastes into LINE. Uses the login URL and the sign-in word that fit this person. */
export function buildInviteMessage(r: InviteResult): string {
  const kind = r.loginKind === "email" ? "อีเมล" : "ชื่อผู้ใช้";
  return [
    `สวัสดีครับ คุณ${firstWord(r.displayName)}`,
    `บัญชี GV One ของคุณพร้อมแล้ว กดลิงก์นี้เพื่อตั้งรหัสผ่านครั้งแรก ใช้ได้ครั้งเดียว ก่อนวันที่ ${formatDate(r.expiresAt)}`,
    r.url,
    `ตั้งรหัสผ่านแล้ว เข้าใช้งานทุกวันที่ ${r.loginUrl} ด้วย${kind} ${r.login}`,
  ].join("\n");
}

/**
 * The one-time login link for a person: shown after HR adds an employee, and again when HR makes a link from the list.
 * It only ever shows the link and a message to send. The system never shows a password; the person sets their own.
 */
export function InviteDialog({ open, onOpenChange, employee, mode, confirmFirst = false, onViewEmployee }: InviteDialogProps) {
  const invite = useCreateInvite();
  const [confirmed, setConfirmed] = useState(false);
  const [copied, setCopied] = useState<"link" | "message" | null>(null);
  const [now, setNow] = useState(0);
  const startedRef = useRef<string | null>(null);
  const skipPopRef = useRef(false);
  const linkRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const employeeId = employee?.id ?? null;
  const visible = open && !!employee;
  const needsConfirm = confirmFirst && !confirmed;

  // Start from a clean slate every time the dialog opens or points at someone else.
  const { reset } = invite;
  useEffect(() => {
    if (!visible) {
      startedRef.current = null;
      setConfirmed(false);
      setCopied(null);
      reset();
    }
  }, [visible, employeeId, reset]);

  // Make the link once per opening. The ref also stops React strict mode from making two, because the second would kill the first.
  const { mutate } = invite;
  useEffect(() => {
    if (!visible || !employeeId || needsConfirm) return;
    if (startedRef.current === employeeId) return;
    startedRef.current = employeeId;
    mutate({ id: employeeId });
  }, [visible, employeeId, needsConfirm, mutate]);

  // "Days left" needs the clock, which render may not read; it is set once when a result arrives.
  const result = invite.data?.data;
  useEffect(() => {
    if (result) setNow(Date.now());
  }, [result]);

  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  const message = useMemo(() => (result ? buildInviteMessage(result) : ""), [result]);

  async function copy(kind: "link" | "message") {
    if (!result) return;
    const field = kind === "link" ? linkRef.current : messageRef.current;
    const ok = await copyToClipboard(kind === "link" ? result.url : message, field);
    if (ok) {
      setCopied(kind);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(null), 2000);
    } else {
      field?.focus();
      field?.select();
      toast.error("คัดลอกไม่ได้ ข้อความในช่องถูกเลือกไว้แล้ว กดค้างแล้วเลือก คัดลอก เอง");
    }
  }

  function retry() {
    if (!employeeId) return;
    invite.mutate({ id: employeeId });
  }

  function viewEmployee() {
    if (!employeeId) return;
    skipPopRef.current = true; // the caller navigates away, so the back-button entry must not be undone
    onViewEmployee?.(employeeId);
  }

  const who = result?.displayName ?? employee?.name ?? "";
  const meta = [employee?.code ? `รหัส ${employee.code}` : null, employee?.department].filter(Boolean).join(" · ");

  let title = "เพิ่มพนักงานแล้ว";
  if (mode === "regenerate") {
    if (needsConfirm) title = "สร้างลิงก์ใหม่";
    else if (result) title = result.accountCreated ? "สร้างลิงก์แล้ว" : "สร้างลิงก์ใหม่แล้ว";
    else if (invite.isError) title = "สร้างลิงก์ไม่สำเร็จ";
    else title = "กำลังสร้างลิงก์";
  }

  const days = result && now ? daysLeft(result.expiresAt, now) : 0;

  return (
    <Dialog open={visible} onOpenChange={onOpenChange} skipPopRef={skipPopRef}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl leading-snug">
            {result && <CheckCircle2 className="size-6 shrink-0 text-success" aria-hidden="true" />}
            {title}
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            {who}
            {meta && <> {meta}</>}
          </DialogDescription>
        </DialogHeader>

        {needsConfirm && (
          <p className="rounded-lg bg-accent px-3 py-2.5 text-sm leading-relaxed">
            ลิงก์เดิมจะใช้ไม่ได้อีก พนักงานต้องใช้ลิงก์ใหม่ที่สร้างตอนนี้
          </p>
        )}

        {!needsConfirm && invite.isPending && (
          <div className="flex items-center gap-2 py-6 text-sm leading-relaxed text-muted-foreground" role="status">
            <Loader2 className="size-5 animate-spin" aria-hidden="true" />
            กำลังสร้างลิงก์ตั้งรหัสผ่านครั้งแรก
          </div>
        )}

        {!needsConfirm && invite.isError && (
          <ErrorState
            title={invite.error instanceof ApiError && invite.error.status === 403 ? "บัญชีนี้ยังไม่มีสิทธิ์สร้างลิงก์" : "สร้างลิงก์ไม่สำเร็จ"}
            error={invite.error}
            description={invite.error instanceof ApiError && invite.error.status < 500 ? invite.error.message : undefined}
            onRetry={() => retry()}
            className="py-8"
          />
        )}

        {result && (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="invite-link" className="text-sm">
                ลิงก์ตั้งรหัสผ่านครั้งแรก
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="invite-link"
                  ref={linkRef}
                  readOnly
                  value={result.url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-11 min-w-0 flex-1"
                />
                <Button className="h-11 shrink-0 px-4" onClick={() => copy("link")}>
                  {copied === "link" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                  {copied === "link" ? "คัดลอกลิงก์แล้ว" : "คัดลอกลิงก์"}
                </Button>
              </div>
              <p className="flex items-start gap-2 rounded-lg bg-accent px-3 py-2 text-sm leading-relaxed">
                <Clock className="mt-[0.3em] size-4 shrink-0" aria-hidden="true" />
                <span>
                  ใช้ได้ครั้งเดียว หมดอายุวันที่ {formatDate(result.expiresAt)}
                  {days > 0 && ` (อีก ${days} วัน)`}
                </span>
              </p>
              {mode === "regenerate" && !result.accountCreated && (
                <p className="text-sm leading-relaxed text-muted-foreground">ลิงก์เดิมของ {firstWord(result.displayName)} ใช้ไม่ได้อีกแล้ว</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="invite-message" className="text-sm">
                ข้อความส่งให้พนักงาน
              </Label>
              <Textarea
                id="invite-message"
                ref={messageRef}
                readOnly
                value={message}
                onFocus={(e) => e.currentTarget.select()}
                className="min-h-36 text-sm leading-relaxed"
              />
              <Button variant="outline" className="h-11" onClick={() => copy("message")}>
                {copied === "message" ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                {copied === "message" ? "คัดลอกข้อความแล้ว" : "คัดลอกข้อความ"}
              </Button>
            </div>

            <p className="flex items-start gap-2 rounded-lg bg-accent px-3 py-2 text-sm leading-relaxed">
              <ShieldCheck className="mt-[0.3em] size-4 shrink-0" aria-hidden="true" />
              <span>ระบบไม่แสดงรหัสผ่านให้ใคร พนักงานตั้งรหัสผ่านเองเมื่อเปิดลิงก์</span>
            </p>
            <span className="sr-only" role="status">
              {copied === "link" ? "คัดลอกลิงก์แล้ว" : copied === "message" ? "คัดลอกข้อความแล้ว" : ""}
            </span>
          </div>
        )}

        <DialogFooter>
          {needsConfirm ? (
            <>
              <Button variant="outline" className="h-11" onClick={() => onOpenChange(false)}>
                ยกเลิก
              </Button>
              <Button className="h-11" onClick={() => setConfirmed(true)}>
                สร้างลิงก์ใหม่
              </Button>
            </>
          ) : (
            <>
              {onViewEmployee && (
                <Button variant="outline" className="h-11" onClick={viewEmployee}>
                  ไปหน้าพนักงาน
                </Button>
              )}
              <Button variant="outline" className="h-11" onClick={() => onOpenChange(false)}>
                ปิด
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
