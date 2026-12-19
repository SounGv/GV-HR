"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  Save,
  Loader2,
  User as UserIcon,
  Phone,
  MapPin,
  Landmark,
  ShieldAlert,
  Lock,
  MessageCircle,
  Bell,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";
import { PushSettings } from "@/features/push/push-settings";
import QRCode from "qrcode";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ErrorState, TableLoadingState } from "@/components/shared/states";
import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { getInitials, fullName } from "@/lib/format";
import { useAuth } from "@/features/auth/auth-context";
import { fileToSquareDataUrl } from "@/lib/image";
import { selfProfileSchema, type SelfProfileInput } from "./schema";
import { useGenerateLineLinkCode, useLineStatus, useMyProfile, useUnlinkLine, useUpdateMyProfile } from "./hooks";
import type { MyProfile } from "./types";

type FormState = Record<string, string>;

const GENDERS = [
  { v: "", label: "ไม่ระบุ" },
  { v: "MALE", label: "ชาย" },
  { v: "FEMALE", label: "หญิง" },
  { v: "OTHER", label: "อื่นๆ" },
];
const MARITAL = [
  { v: "", label: "ไม่ระบุ" },
  { v: "SINGLE", label: "โสด" },
  { v: "MARRIED", label: "สมรส" },
  { v: "DIVORCED", label: "หย่า" },
  { v: "WIDOWED", label: "หม้าย" },
];
const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "ทำงานอยู่",
  PROBATION: "ทดลองงาน",
  SUSPENDED: "พักงาน",
  TERMINATED: "พ้นสภาพ",
};

function toFormState(p: MyProfile): FormState {
  const s: FormState = {};
  for (const [k, v] of Object.entries(p)) {
    if (v && typeof v === "object") continue; // nested read-only objects handled separately
    s[k] = v == null ? "" : String(v);
  }
  s.dateOfBirth = p.dateOfBirth ? p.dateOfBirth.slice(0, 10) : "";
  return s;
}

export function SelfProfileForm() {
  const router = useRouter();
  // One branch: no สาขา row under ข้อมูลการจ้างงาน (lib/branch-mode.ts).
  const { singleBranch } = useAuth();
  const { data, isLoading, isError, refetch } = useMyProfile();
  const updateMut = useUpdateMyProfile();
  const [form, setForm] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const avatarRef = useRef<HTMLInputElement>(null);

  const profile = data?.data;
  useEffect(() => {
    if (profile && !form) setForm(toFormState(profile));
  }, [profile, form]);

  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading || !form || !profile) return <TableLoadingState rows={8} />;

  const set = (k: string, v: string) => setForm((f) => ({ ...(f as FormState), [k]: v }));

  async function onPickAvatar(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("เลือกไฟล์รูปภาพ");
    try {
      const dataUrl = await fileToSquareDataUrl(file, 256);
      if (dataUrl.length > 3_000_000) return toast.error("รูปใหญ่เกินไป เลือกรูปที่เล็กลง");
      set("avatarUrl", dataUrl);
      toast.success("ใส่รูปแล้ว กด บันทึกโปรไฟล์ เพื่อเก็บรูปนี้");
    } catch (e) {
      // lib/image only throws Thai messages; anything else gets the plain fallback.
      toast.error(e instanceof Error && /[฀-๿]/.test(e.message) ? e.message : failText("เปลี่ยนรูปโปรไฟล์"));
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setErrors({});
    const parsed = selfProfileSchema.safeParse(form);
    if (!parsed.success) {
      const fe: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const k = String(issue.path[0]);
        if (!fe[k]) fe[k] = issue.message;
      }
      setErrors(fe);
      toast.error("ข้อมูลบางช่องไม่ถูก ตรวจช่องที่มีตัวแดงแล้วบันทึกอีกครั้ง");
      return;
    }
    try {
      const res = await updateMut.mutateAsync(parsed.data as SelfProfileInput);
      setForm(toFormState(res.data));
      toast.success("บันทึกโปรไฟล์แล้ว");
      router.refresh(); // refresh server shell so the topbar avatar updates
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("บันทึกโปรไฟล์"));
    }
  }

  const name = fullName(form.firstName, form.lastName) || profile.employeeCode;

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      {/* Header + avatar */}
      <Card className="relative overflow-hidden border-0 bg-bar p-6 text-white">
        <div className="relative flex flex-col items-center gap-4 sm:flex-row sm:items-center">
          <div className="relative">
            <Avatar className="size-20 ring-2 ring-white/15">
              {form.avatarUrl && <AvatarImage src={form.avatarUrl} alt={name} />}
              <AvatarFallback className="bg-white/10 text-xl text-white">
                {getInitials(form.firstName, form.lastName)}
              </AvatarFallback>
            </Avatar>
            <button
              type="button"
              onClick={() => avatarRef.current?.click()}
              className="absolute -right-1 -bottom-1 flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground shadow ring-2 ring-sidebar transition hover:opacity-90"
              aria-label="เปลี่ยนรูปโปรไฟล์"
            >
              <Camera className="size-4" />
            </button>
            <input
              ref={avatarRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                onPickAvatar(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          <div className="min-w-0 text-center sm:text-left">
            <p className="truncate text-xl font-semibold">{name}</p>
            <p className="text-sm text-slate-300">
              {profile.position?.title ?? "-"}
              {profile.department ? ` · ${profile.department.name}` : ""}
            </p>
            <p className="mt-0.5 text-xs text-slate-300">รหัสพนักงาน {profile.employeeCode}</p>
          </div>
        </div>
      </Card>

      {/* Basic identity */}
      <Section icon={UserIcon} title="ข้อมูลส่วนตัว" desc="ชื่อ ชื่อเล่น และข้อมูลพื้นฐาน">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ชื่อ" required error={errors.firstName}>
            <Input value={form.firstName} onChange={(e) => set("firstName", e.target.value)} autoComplete="given-name" />
          </Field>
          <Field label="นามสกุล" error={errors.lastName}>
            <Input value={form.lastName} onChange={(e) => set("lastName", e.target.value)} autoComplete="family-name" />
          </Field>
          <Field label="ชื่อเล่น" error={errors.nickname}>
            <Input value={form.nickname} onChange={(e) => set("nickname", e.target.value)} />
          </Field>
          <Field label="เพศ">
            <NativeSelect value={form.gender} onChange={(v) => set("gender", v)} options={GENDERS} />
          </Field>
          <Field label="วันเกิด" error={errors.dateOfBirth}>
            <Input type="date" value={form.dateOfBirth} onChange={(e) => set("dateOfBirth", e.target.value)} />
          </Field>
          <Field label="สถานภาพสมรส">
            <NativeSelect value={form.maritalStatus} onChange={(v) => set("maritalStatus", v)} options={MARITAL} />
          </Field>
          <Field label="เลขบัตรประชาชน" error={errors.nationalId}>
            <Input value={form.nationalId} onChange={(e) => set("nationalId", e.target.value)} inputMode="numeric" maxLength={13} />
          </Field>
        </div>
      </Section>

      {/* Contact */}
      <Section icon={Phone} title="ช่องทางติดต่อ" desc="โทรศัพท์และอีเมลส่วนตัว">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="โทรศัพท์" error={errors.phone}>
            <Input value={form.phone} onChange={(e) => set("phone", e.target.value)} type="tel" inputMode="tel" autoComplete="tel" />
          </Field>
          <Field label="อีเมล" error={errors.email}>
            <Input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" />
          </Field>
        </div>
      </Section>

      {/* Address */}
      <Section icon={MapPin} title="ที่อยู่" desc="ที่อยู่ปัจจุบัน">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="ที่อยู่ (บ้านเลขที่ ถนน)" error={errors.addressLine}>
              <Textarea rows={2} value={form.addressLine} onChange={(e) => set("addressLine", e.target.value)} />
            </Field>
          </div>
          <Field label="แขวง/ตำบล"><Input value={form.subDistrict} onChange={(e) => set("subDistrict", e.target.value)} /></Field>
          <Field label="เขต/อำเภอ"><Input value={form.district} onChange={(e) => set("district", e.target.value)} /></Field>
          <Field label="จังหวัด"><Input value={form.province} onChange={(e) => set("province", e.target.value)} /></Field>
          <Field label="รหัสไปรษณีย์"><Input value={form.postalCode} onChange={(e) => set("postalCode", e.target.value)} inputMode="numeric" maxLength={5} /></Field>
        </div>
      </Section>

      {/* Bank */}
      <Section icon={Landmark} title="บัญชีรับเงินเดือน" desc="ใช้สำหรับการจ่ายเงินเดือน">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="ธนาคาร"><Input value={form.bankName} onChange={(e) => set("bankName", e.target.value)} /></Field>
          <Field label="เลขที่บัญชี"><Input value={form.bankAccountNo} onChange={(e) => set("bankAccountNo", e.target.value)} inputMode="numeric" /></Field>
          <Field label="สาขา"><Input value={form.bankBranch} onChange={(e) => set("bankBranch", e.target.value)} /></Field>
        </div>
      </Section>

      {/* Emergency */}
      <Section icon={ShieldAlert} title="ผู้ติดต่อกรณีฉุกเฉิน" desc="บุคคลที่ติดต่อได้เมื่อจำเป็น">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="ชื่อผู้ติดต่อ"><Input value={form.emergencyContactName} onChange={(e) => set("emergencyContactName", e.target.value)} /></Field>
          <Field label="เบอร์โทร"><Input value={form.emergencyContactPhone} onChange={(e) => set("emergencyContactPhone", e.target.value)} type="tel" inputMode="tel" /></Field>
          <Field label="ความสัมพันธ์"><Input value={form.emergencyContactRelation} onChange={(e) => set("emergencyContactRelation", e.target.value)} /></Field>
        </div>
      </Section>

      {/* Notification channels */}
      <Section icon={MessageCircle} title="การแจ้งเตือนทาง LINE" desc="รับแจ้งเตือนจากระบบผ่าน LINE เพิ่มเติมจากในแอป">
        <LineConnect profile={profile} onChange={() => refetch()} />
      </Section>

      <Section icon={Bell} title="แจ้งเตือนบนมือถือ" desc="เด้งที่หน้าจอและขึ้นเลขบนไอคอนแอป แม้ปิดแอปอยู่ (เฉพาะเครื่องนี้)">
        <PushSettings />
      </Section>

      {/* Read-only HR-controlled */}
      <Section icon={Lock} title="ข้อมูลการจ้างงาน" desc="HR เป็นคนแก้ส่วนนี้ ถ้าข้อมูลผิด แจ้ง HR">
        <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <ReadOnly label="รหัสพนักงาน" value={profile.employeeCode} />
          <ReadOnly label="ฝ่าย/แผนก" value={profile.department?.name ?? "-"} />
          <ReadOnly label="ตำแหน่ง" value={profile.position?.title ?? "-"} />
          {!singleBranch && <ReadOnly label="สาขา" value={profile.branch?.name ?? "-"} />}
          <ReadOnly label="สถานะ" value={STATUS_LABEL[profile.status] ?? profile.status} />
          <ReadOnly label="วันเริ่มงาน" value={profile.hireDate ? profile.hireDate.slice(0, 10) : "-"} />
        </div>
      </Section>

      {/* md:pr-24 clears the floating AI launcher (fixed bottom-6 right-6 size-14, z-40) */}
      <div className="sticky bottom-[calc(var(--gv-tabbar)+env(safe-area-inset-bottom))] z-10 flex justify-end md:bottom-4 md:pr-24">
        <div className="rounded-lg border border-border bg-background p-2 ">
          <Button type="submit" disabled={updateMut.isPending}>
            {updateMut.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            บันทึกโปรไฟล์
          </Button>
        </div>
      </div>
    </form>
  );
}

function Section({
  icon: Icon,
  title,
  desc,
  children,
}: {
  icon: typeof UserIcon;
  title: string;
  desc: string;
  children: ReactNode;
}) {
  return (
    <Card className="gap-4 p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary">
          <Icon className="size-4 text-primary-foreground" />
        </span>
        <div>
          <h2 className="font-semibold text-foreground">{title}</h2>
          <p className="text-xs text-muted-foreground">{desc}</p>
        </div>
      </div>
      {children}
    </Card>
  );
}

function Field({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      {/* The field sits inside its label, so tapping the name focuses it and a screen reader reads the name with it. */}
      <label className="block space-y-1.5">
        <span className="block text-xs font-medium text-muted-foreground">
          {label} {required && <span className="text-destructive">*</span>}
        </span>
        {children}
      </label>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function NativeSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { v: string; label: string }[];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 w-full rounded-md border border-[color:var(--field-border)] bg-[var(--field-bg)] px-3 text-base outline-none focus:ring-2 focus:ring-primary/40"
    >
      {options.map((o) => (
        <option key={o.v} value={o.v}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/40 px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-medium text-foreground">{value}</p>
    </div>
  );
}

/** One-tap LINE Login when the channel is configured; otherwise the older link-code flow. */
function LineConnect({ profile, onChange }: { profile: MyProfile; onChange: () => void }) {
  const status = useLineStatus();
  const linked = !!profile.lineUserId;
  if (!linked && status.isLoading) return null;
  if (!linked && status.data?.data.loginEnabled) return <LineLoginButton />;
  return <LineConnectCode profile={profile} onChange={onChange} />;
}

export function LineLoginButton() {
  return (
    <div className="space-y-2">
      <a
        href="/api/profile/line/login"
        className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-[#06C755] px-4 text-base font-semibold text-white hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#06C755]"
      >
        <MessageCircle className="size-4" aria-hidden="true" />
        เชื่อมต่อ LINE
      </a>
      <p className="text-sm text-muted-foreground">กดแล้วไปหน้า LINE ยืนยัน กลับมาติ๊กยินยอม เสร็จในครั้งเดียว ชื่อ LINE ไม่ต้องตรงกับชื่อพนักงาน</p>
    </div>
  );
}

function LineConnectCode({ profile, onChange }: { profile: MyProfile; onChange: () => void }) {
  const [link, setLink] = useState<{ code: string; expiresAt: string; chatUrl: string | null } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const generateMut = useGenerateLineLinkCode();
  const unlinkMut = useUnlinkLine();
  const linked = !!profile.lineUserId;
  const wasLinked = useRef(linked);

  async function generate() {
    try {
      const res = await generateMut.mutateAsync();
      setLink(res.data);
      setQr(res.data.chatUrl ? await QRCode.toDataURL(res.data.chatUrl, { margin: 1, width: 360 }) : null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("เตรียมเชื่อมต่อ LINE"));
    }
  }

  // Ready before the tap, so "เชื่อมต่อ LINE" is a plain link straight into LINE
  // (a link opened after waiting on the server is often blocked on iPhone).
  useEffect(() => {
    if (!linked && !link && !generateMut.isPending) void generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked]);

  // While a code is out, look every 3 s whether the bot has linked it.
  useEffect(() => {
    if (linked || !link) return;
    const t = setInterval(onChange, 3000);
    return () => clearInterval(t);
  }, [linked, link, onChange]);

  useEffect(() => {
    if (linked && !wasLinked.current) toast.success("เชื่อมต่อ LINE แล้ว จะได้รับการแจ้งเตือนทาง LINE ด้วย");
    wasLinked.current = linked;
  }, [linked]);

  async function unlink() {
    try {
      await unlinkMut.mutateAsync();
      setLink(null);
      toast.success("ยกเลิกการเชื่อมต่อ LINE แล้ว");
      onChange();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ยกเลิกการเชื่อมต่อ"));
    }
  }

  if (linked) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-success-muted px-3 py-2.5">
        <p className="text-sm text-foreground">✓ เชื่อมต่อ LINE แล้ว คุณจะได้รับการแจ้งเตือนทาง LINE ด้วย</p>
        <Button type="button" variant="outline" size="sm" onClick={unlink} disabled={unlinkMut.isPending}>
          {unlinkMut.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Unlink className="size-3.5" />}
          ยกเลิกการเชื่อมต่อ
        </Button>
      </div>
    );
  }

  const expired = !!link && new Date(link.expiresAt).getTime() < Date.now();
  if (!link || expired || !link.chatUrl) {
    return (
      <div className="space-y-2">
        <Button type="button" onClick={generate} disabled={generateMut.isPending}>
          {generateMut.isPending ? <Loader2 className="size-4 animate-spin" /> : <MessageCircle className="size-4" />}
          {expired ? "สร้างลิงก์เชื่อมต่อใหม่" : "เตรียมเชื่อมต่อ LINE"}
        </Button>
        {link && !link.chatUrl && (
          <p className="text-sm text-muted-foreground">
            เพิ่มเพื่อน LINE ของบริษัท แล้วส่งรหัส <b className="font-mono tracking-widest text-foreground">{link.code}</b> เป็นข้อความ
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <a
        href={link.chatUrl}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#06C755] px-4 text-sm font-semibold text-white hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#06C755]"
      >
        <MessageCircle className="size-4" aria-hidden="true" />
        เชื่อมต่อ LINE
      </a>
      <p className="text-sm leading-relaxed text-muted-foreground">
        กดแล้ว LINE จะเปิดแชทของบริษัทพร้อมรหัส <b className="font-mono tracking-widest text-foreground">{link.code}</b> ให้กด <b className="text-foreground">ส่ง</b> ครั้งเดียว
        ถ้ายังไม่เคยเพิ่มเพื่อน ให้กดเพิ่มเพื่อนด้วย หน้านี้จะเปลี่ยนเป็น &quot;เชื่อมต่อแล้ว&quot; เอง
      </p>
      {qr && (
        <div className="hidden items-center gap-4 rounded-lg border border-dashed border-border p-3 md:flex">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR สำหรับเชื่อมต่อ LINE" className="size-32 rounded bg-white p-1" />
          <p className="text-sm text-muted-foreground">
            อยู่บนคอม: สแกน QR นี้ด้วยกล้องมือถือ LINE จะเปิดพร้อมรหัส แล้วกดส่ง
            <br />
            ใช้ได้ถึง {new Date(link.expiresAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })} น.
          </p>
        </div>
      )}
    </div>
  );
}
