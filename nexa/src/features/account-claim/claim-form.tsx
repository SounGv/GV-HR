"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, CircleAlert, Copy, TriangleAlert, XCircle } from "lucide-react";
import { toast } from "sonner";

import { InstallButton } from "@/components/pwa/install-prompt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BODY, H1, Notice } from "@/features/auth/start-form";
import { LoginButton } from "@/features/auth/login-button";
import { api, ApiError, type Envelope } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";

import type { ClaimResult } from "./claim-types";

const FIELD =
  "h-12 rounded border border-[var(--lg-field)] !bg-white text-base text-[var(--login-text-primary)] placeholder:text-[var(--login-text-secondary)] focus-visible:border-[#1976d2] focus-visible:ring-[#1976d2]/25";
const LABEL = "text-sm font-semibold text-[var(--login-text-primary)]";
const HINT = "text-sm font-normal text-[var(--login-text-secondary)]";

/** What the three boxes hold. The server wants them as firstName, lastName and nickname (see onSubmit). */
const EMPTY = { first: "", last: "", nick: "" };

/** "09:45 น." in Thai time, from the ISO time the server sent. */
function clockTime(iso: string): string {
  return `${new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" })} น.`;
}

async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("คัดลอกไม่ได้ กดค้างที่ข้อความแล้วเลือกคัดลอกเอง");
  }
}

/**
 * The page behind the link posted once in the company LINE group (/open). The person types first name, surname and nickname;
 * the server finds them and answers on this same page with the user name and a new password (shown once), the sign-in link
 * and the clip link. Nothing here is saved in the browser: the password lives only in this component's state.
 */
export function ClaimForm() {
  const [input, setInput] = useState(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ClaimResult | null>(null);

  const complete = Object.values(input).every((v) => v.trim().length > 0);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!complete || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.post<Envelope<ClaimResult>>("/api/auth/claim", { firstName: input.first, lastName: input.last, nickname: input.nick });
      setResult(res.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : failText("ค้นหาบัญชี"));
    } finally {
      setSubmitting(false);
    }
  }

  const retry = () => setResult(null);

  if (result?.state === "ok") {
    return (
      <div className="gv-wipe">
        <Notice tone="success" icon={CheckCircle2}>
          พบบัญชีของคุณแล้ว
        </Notice>
        <h1 className={H1}>{result.displayName}</h1>

        <div className="mt-5 space-y-4">
          <Credential label="ชื่อผู้ใช้" hint="คือรหัสพนักงาน" value={result.username} copied="คัดลอกชื่อผู้ใช้แล้ว" />
          <Credential label="รหัสผ่าน" value={result.password} copied="คัดลอกรหัสผ่านแล้ว" />
        </div>
        <p className="mt-3 text-sm leading-relaxed text-[var(--login-text-secondary)]">
          รหัสผ่านนี้แสดงครั้งเดียว คัดลอกหรือจดไว้ก่อนปิดหน้า ถ้าทำหาย แจ้ง HR
        </p>

        <Button render={<Link href="/login" />} nativeButton={false} size="lg" className="mt-5 h-12 w-full rounded bg-[#1976d2] text-base font-medium text-white hover:bg-[#1565c0]">
          เข้าสู่ระบบ GV One
        </Button>
        <Button
          render={<a href={result.helpUrl} target="_blank" rel="noopener noreferrer" />}
          nativeButton={false}
          variant="outline"
          size="lg"
          className="mt-3 h-12 w-full rounded border-[var(--lg-field)] !bg-white text-base !text-[var(--login-text-primary)]"
        >
          ดูคลิปสอนเริ่มใช้งาน
        </Button>
        <InstallButton className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded border border-[var(--lg-field)] bg-white text-base font-medium text-[var(--login-text-primary)]" />
      </div>
    );
  }

  if (result?.state === "not_found") {
    return (
      <div>
        <Notice tone="warning" icon={TriangleAlert}>
          ไม่พบข้อมูลที่ตรงกัน
        </Notice>
        <h1 className={H1}>ลองกรอกอีกครั้ง</h1>
        <p className={BODY}>
          ลองกรอกชื่อจริง นามสกุลจริง หรือชื่อเล่นที่ใช้ในบริษัทอีกครั้ง ไม่ต้องใส่คำนำหน้า ถ้ากรอกถูกแล้วแต่ยังไม่พบ แจ้ง HR พร้อมบอกชื่อและนามสกุล
        </p>
        <p className="mt-2 text-sm leading-relaxed text-[var(--login-text-secondary)]">
          เหลืออีก {result.triesLeft} ครั้งก่อนระบบพักการตรวจสอบ
        </p>
        <LoginButton type="button" className="mt-5" onClick={retry}>
          ลองใหม่
        </LoginButton>
      </div>
    );
  }

  if (result?.state === "used") {
    return (
      <div>
        <Notice tone="warning" icon={TriangleAlert}>
          บัญชีนี้เปิดใช้งานแล้ว
        </Notice>
        <h1 className={H1}>ขอรหัสซ้ำที่หน้านี้ไม่ได้</h1>
        <p className={BODY}>ถ้าเป็นคุณ ไปหน้าเข้าสู่ระบบได้เลย ถ้าจำรหัสผ่านไม่ได้ แจ้ง HR</p>
        <p className="mt-2 text-base leading-relaxed text-[var(--login-text-secondary)]">
          ถ้าคุณยังไม่เคยเปิดบัญชีนี้ แจ้ง HR ทันที เพราะอาจมีคนอื่นเปิดแทน
        </p>
        <Button render={<Link href="/login" />} nativeButton={false} size="lg" className="mt-5 h-12 w-full rounded bg-[#1976d2] text-base font-medium text-white hover:bg-[#1565c0]">
          ไปหน้าเข้าสู่ระบบ
        </Button>
      </div>
    );
  }

  if (result?.state === "ask_hr") {
    return (
      <div>
        <Notice tone="warning" icon={TriangleAlert}>
          ขอที่หน้านี้ไม่ได้
        </Notice>
        <h1 className={H1}>แจ้ง HR ให้ส่งรหัสให้</h1>
        <p className={BODY}>บัญชีของคุณมีสิทธิ์พิเศษ HR จึงส่งชื่อผู้ใช้และรหัสผ่านให้โดยตรง แจ้ง HR พร้อมบอกชื่อและนามสกุล</p>
      </div>
    );
  }

  if (result?.state === "no_account") {
    return (
      <div>
        <Notice tone="warning" icon={TriangleAlert}>
          ยังไม่มีบัญชีเข้าใช้งาน
        </Notice>
        <h1 className={H1}>แจ้ง HR ให้สร้างบัญชี</h1>
        <p className={BODY}>ข้อมูลของคุณมีในระบบแล้ว แต่ HR ยังไม่ได้สร้างบัญชีเข้าใช้งานให้ แจ้ง HR พร้อมบอกชื่อและนามสกุล</p>
      </div>
    );
  }

  if (result?.state === "locked") {
    return (
      <div>
        <Notice tone="danger" icon={XCircle}>
          กรอกผิดหลายครั้ง
        </Notice>
        <h1 className={H1}>ระบบพักการตรวจสอบ</h1>
        <p className={BODY}>ลองใหม่ได้หลังเวลา {clockTime(result.retryAt)} ถ้าอยากเปิดบัญชีตอนนี้ แจ้ง HR</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div>
        <h1 className="text-2xl leading-snug font-medium text-[var(--login-text-primary)]">ขอชื่อผู้ใช้และรหัสผ่าน</h1>
        <p className={BODY}>กรอก 3 ช่องนี้ ระบบหาบัญชีของคุณ แล้วส่งชื่อผู้ใช้ รหัสผ่าน ลิงก์เข้าระบบ และคลิปสอนกลับมาให้ที่หน้านี้</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="claim-first" className={LABEL}>
          ชื่อ <span className={HINT}>ไม่ต้องใส่คำนำหน้า</span>
        </Label>
        <Input
          id="claim-first"
          value={input.first}
          onChange={(e) => setInput({ ...input, first: e.target.value })}
          autoComplete="off"
          placeholder="เช่น สมชาย"
          className={FIELD}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="claim-last" className={LABEL}>
          นามสกุล
        </Label>
        <Input
          id="claim-last"
          value={input.last}
          onChange={(e) => setInput({ ...input, last: e.target.value })}
          autoComplete="off"
          placeholder="เช่น ใจดี"
          className={FIELD}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="claim-nick" className={LABEL}>
          ชื่อเล่น <span className={HINT}>ชื่อเล่นที่ให้ HR ไว้</span>
        </Label>
        <Input
          id="claim-nick"
          value={input.nick}
          onChange={(e) => setInput({ ...input, nick: e.target.value })}
          autoComplete="off"
          placeholder="เช่น ชาย"
          className={FIELD}
        />
      </div>

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2.5 rounded border border-[var(--login-error)]/40 bg-[var(--login-error)]/10 px-3.5 py-3 text-sm font-semibold text-[var(--login-error)]"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      <LoginButton type="submit" loading={submitting} disabled={!complete}>
        {submitting ? "กำลังค้นหาบัญชี" : "ค้นหาบัญชีของฉัน"}
      </LoginButton>
      <p className="text-sm leading-relaxed text-[var(--login-text-secondary)]">ใช้เทียบกับข้อมูลพนักงานเท่านั้น คนอื่นไม่เห็น</p>
    </form>
  );
}

function Credential({ label, hint, value, copied }: { label: string; hint?: string; value: string; copied: string }) {
  return (
    <div>
      <p className={LABEL}>
        {label} {hint && <span className={HINT}>{hint}</span>}
      </p>
      <div className="mt-2 flex items-center gap-3 rounded border border-[var(--lg-field)] bg-white px-4 py-2">
        <span className="min-w-0 flex-1 text-xl leading-relaxed font-medium tracking-wide break-all text-[var(--login-text-primary)] select-all tabular-nums">
          {value}
        </span>
        <Button
          type="button"
          variant="outline"
          className="h-11 min-w-11 shrink-0 gap-1.5 rounded border-[var(--lg-field)] !bg-white px-3 text-sm !text-[var(--login-text-primary)]"
          onClick={() => void copyText(value, copied)}
          aria-label={`คัดลอก${label}`}
        >
          <Copy className="size-4" aria-hidden="true" />
          คัดลอก
        </Button>
      </div>
    </div>
  );
}
