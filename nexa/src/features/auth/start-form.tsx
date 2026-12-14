"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, CircleAlert, Loader2, TriangleAlert, XCircle, type LucideIcon } from "lucide-react";

import { ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type { StartLinkInfo } from "@/features/employee/invite-types";
import { api, ApiError, type Envelope } from "@/lib/api/client";
import { passwordSchema } from "@/lib/auth/password-policy";
import { failText } from "@/lib/fail-text";
import { cn } from "@/lib/utils";

import { PasswordInput } from "./password-input";

/** The four rules of passwordSchema (src/lib/auth/password-policy.ts), one line each so the person sees which one is still missing. */
const RULES: { label: string; test: (v: string) => boolean }[] = [
  { label: "อย่างน้อย 8 ตัวอักษร", test: (v) => v.length >= 8 },
  { label: "มีตัวพิมพ์เล็ก", test: (v) => /[a-z]/.test(v) },
  { label: "มีตัวพิมพ์ใหญ่", test: (v) => /[A-Z]/.test(v) },
  { label: "มีตัวเลข", test: (v) => /[0-9]/.test(v) },
];

type Phase =
  | { kind: "loading" }
  | { kind: "failed"; error: unknown }
  | { kind: "info"; info: StartLinkInfo }
  | { kind: "done"; login?: string };

const NOTICE_TONE = {
  success: "border-success/25 bg-success-muted text-success",
  warning: "border-warning/25 bg-warning/10 text-warning",
  danger: "border-destructive/25 bg-destructive-muted text-destructive",
} as const;

/** Status as icon plus word, 14px so it reads on a phone. */
export function Notice({ tone, icon: Icon, children }: { tone: keyof typeof NOTICE_TONE; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-start gap-1.5 rounded-sm border px-2.5 py-1 text-sm leading-relaxed font-medium", NOTICE_TONE[tone])}>
      <Icon className="mt-[0.3em] size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

export const H1 = "mt-3 text-2xl leading-snug font-medium text-[var(--login-text-primary)]";
export const BODY = "mt-1 text-base leading-relaxed text-[var(--login-text-secondary)]";

/**
 * The page behind the link HR sends to a new employee. It first asks the server whether the link still works, then shows
 * the set-password form (ok), or says why it cannot be used (expired, used, invalid). The token is only sent to the server
 * as part of those two requests; it is not logged, not saved in the browser and not kept in a query cache.
 */
export function StartForm({ token }: { token: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });

  const check = useCallback(async () => {
    setPhase({ kind: "loading" });
    try {
      const res = await api.get<Envelope<StartLinkInfo>>(`/api/auth/start?token=${encodeURIComponent(token)}`);
      setPhase({ kind: "info", info: res.data });
    } catch (error) {
      setPhase({ kind: "failed", error });
    }
  }, [token]);

  useEffect(() => {
    void check();
  }, [check]);

  if (phase.kind === "loading") {
    return (
      <div className="space-y-4" role="status" aria-label="กำลังตรวจลิงก์">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <span className="sr-only">กำลังตรวจลิงก์</span>
      </div>
    );
  }

  if (phase.kind === "failed") {
    return (
      <ErrorState
        title="ตรวจลิงก์ไม่สำเร็จ"
        description="ตรวจสัญญาณอินเทอร์เน็ต แล้วกด ลองใหม่ ถ้ายังไม่ได้ ขอให้ฝ่ายบุคคลสร้างลิงก์ใหม่ให้"
        onRetry={check}
        className="px-4 py-10"
      />
    );
  }

  if (phase.kind === "done") {
    return (
      <div>
        <Notice tone="success" icon={CheckCircle2}>
          ตั้งรหัสผ่านแล้ว
        </Notice>
        <h1 className={H1}>เข้าใช้งานได้เลย</h1>
        <p className={BODY}>
          {phase.login ? (
            <>
              เข้าสู่ระบบด้วย <span className="font-medium break-all text-[var(--login-text-primary)]">{phase.login}</span> และรหัสผ่านที่ตั้งไว้
            </>
          ) : (
            "เข้าสู่ระบบด้วยรหัสผ่านที่ตั้งไว้"
          )}
        </p>
        <Button render={<Link href="/login" />} size="lg" className="mt-5 h-12 w-full text-base">
          เข้าสู่ระบบ
        </Button>
      </div>
    );
  }

  const { info } = phase;

  if (info.state === "expired") {
    return (
      <div>
        <Notice tone="warning" icon={TriangleAlert}>
          ลิงก์หมดอายุแล้ว
        </Notice>
        <h1 className={H1}>ใช้ลิงก์นี้ไม่ได้</h1>
        <p className={BODY}>ขอให้ฝ่ายบุคคลสร้างลิงก์ใหม่ให้ ลิงก์ใหม่ส่งทางไลน์ได้เหมือนเดิม</p>
      </div>
    );
  }

  if (info.state === "used") {
    return (
      <div>
        <Notice tone="warning" icon={TriangleAlert}>
          ใช้ลิงก์นี้ไปแล้ว
        </Notice>
        <h1 className={H1}>ตั้งรหัสผ่านไว้แล้ว</h1>
        <p className={BODY}>ถ้าจำรหัสผ่านไม่ได้ กด ลืมรหัสผ่าน ที่หน้าเข้าสู่ระบบ</p>
        <Button render={<Link href="/login" />} size="lg" className="mt-5 h-12 w-full text-base">
          ไปหน้าเข้าสู่ระบบ
        </Button>
      </div>
    );
  }

  if (info.state !== "ok") {
    return (
      <div>
        <Notice tone="danger" icon={XCircle}>
          ไม่พบลิงก์นี้
        </Notice>
        <h1 className={H1}>ใช้ลิงก์นี้ไม่ได้</h1>
        <p className={BODY}>ตรวจว่าคัดลอกลิงก์มาครบทั้งเส้น ถ้ายังเปิดไม่ได้ ขอให้ฝ่ายบุคคลสร้างลิงก์ใหม่ให้</p>
      </div>
    );
  }

  return <SetPasswordForm token={token} info={info} onDone={(login) => setPhase({ kind: "done", login })} />;
}

function SetPasswordForm({ token, info, onDone }: { token: string; info: StartLinkInfo; onDone: (login?: string) => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const results = RULES.map((r) => r.test(password));
  const allRules = results.every(Boolean);
  const mismatch = confirm.length > 0 && confirm !== password;
  const matches = confirm.length > 0 && confirm === password;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (!allRules || !passwordSchema.safeParse(password).success) return;
    if (password !== confirm) return;
    setSubmitting(true);
    try {
      await api.post("/api/auth/reset-password", { token, password });
      onDone(info.login);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : failText("ตั้งรหัสผ่าน"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <h1 className="text-2xl leading-snug font-medium text-[var(--login-text-primary)]">ตั้งรหัสผ่านครั้งแรก</h1>
      {(info.displayName || info.login) && (
        <p className="mt-1 text-base leading-relaxed text-[var(--login-text-secondary)]">
          {info.displayName && <>บัญชีของ {info.displayName}</>}
          {info.displayName && info.login && <br />}
          {info.login && <span className="break-all">{info.login}</span>}
        </p>
      )}

      <div className="mt-5 space-y-2">
        <Label htmlFor="start-password" className="text-sm text-[var(--login-text-primary)]">
          รหัสผ่านใหม่
        </Label>
        <PasswordInput
          id="start-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          aria-describedby="start-rules"
        />
        <ul id="start-rules" className="space-y-0.5 text-sm" aria-label="เงื่อนไขรหัสผ่าน">
          {RULES.map((r, i) => (
            <li
              key={r.label}
              className={cn(
                "flex min-h-7 items-center gap-2 leading-relaxed",
                results[i] ? "text-success" : tried ? "text-destructive" : "text-[var(--login-text-secondary)]",
              )}
            >
              {results[i] ? <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" /> : <Circle className="size-4 shrink-0" aria-hidden="true" />}
              <span>
                {r.label}
                <span className="sr-only">{results[i] ? " ครบแล้ว" : " ยังไม่ครบ"}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 space-y-2">
        <Label htmlFor="start-confirm" className="text-sm text-[var(--login-text-primary)]">
          พิมพ์รหัสผ่านซ้ำ
        </Label>
        <PasswordInput
          id="start-confirm"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          aria-invalid={mismatch || (tried && !matches)}
          aria-describedby="start-confirm-note"
        />
        <p id="start-confirm-note" role="status" className="min-h-6 text-sm leading-relaxed">
          {mismatch && (
            <span className="flex items-center gap-2 text-destructive">
              <XCircle className="size-4 shrink-0" aria-hidden="true" />
              รหัสผ่านไม่ตรงกัน
            </span>
          )}
          {matches && (
            <span className="flex items-center gap-2 text-success">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              รหัสผ่านตรงกัน
            </span>
          )}
        </p>
      </div>

      {error && (
        <p role="alert" className="mt-2 flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive-muted px-3 py-2.5 text-sm leading-relaxed text-destructive">
          <CircleAlert className="mt-[0.3em] size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      <Button type="submit" size="lg" className="mt-4 h-12 w-full text-base" disabled={submitting}>
        {submitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
        ตั้งรหัสผ่าน
      </Button>
    </form>
  );
}
