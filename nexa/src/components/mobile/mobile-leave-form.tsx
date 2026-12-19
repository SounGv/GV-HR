"use client";

import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";

import { ApiError } from "@/lib/api/client";
import { failText } from "@/lib/fail-text";
import { cn } from "@/lib/utils";
import { DateInput } from "@/components/ui/date-input";
import { FileAttachField } from "@/components/shared/file-attach-field";
import { TimeSelect } from "@/components/shared/time-select";
import { LEAVE_TYPES, LEAVE_UNITS, HALF_DAY_PERIODS } from "@/features/leave/schema";
import { addHoursToTime, computeLeaveDays, computeLeaveHours, canTakeHourly, isLeaveFreeDay, needsMedicalCertificate, medicalCertMessage, noLeaveDayMessage } from "@/features/leave/days";
import { useLeaveHolidays } from "@/features/leave/use-leave-holidays";
import { leaveDaysLeft, remainingLeaveHours } from "@/features/leave/hour-pool";
import { LEAVE_TYPE_LABEL, HALF_DAY_PERIOD_LABEL } from "@/features/leave/labels";
import { useBalances, useCreateLeave, useLeaveOptions, useSickUses } from "@/features/leave/hooks";
import type { LeaveType } from "@/features/leave/types";
import { MobileActionFooter, MobilePrimaryButton } from "./mobile-action-footer";
import { MobileAlertBanner, MobileSuccessCard } from "./mobile-alert-banner";
import { MobileScreen } from "./mobile-screen";

const FORM_ID = "mobile-leave-form";
const LIST = "/leave";


const formSchema = z
  .object({
    type: z.enum(LEAVE_TYPES),
    startDate: z.string().min(1, "เลือกวันเริ่ม"),
    endDate: z.string().min(1, "เลือกวันสิ้นสุด"),
    halfDay: z.boolean(),
    halfDayPeriod: z.enum(HALF_DAY_PERIODS).optional(),
    unit: z.enum(LEAVE_UNITS),
    startTime: z.string().optional(),
    endTime: z.string().optional(),
    reason: z.string().optional(),
    attachmentUrl: z.string().optional(),
  })
  .refine((d) => d.endDate >= d.startDate, {
    message: "วันสิ้นสุดต้องไม่ก่อนวันเริ่ม",
    path: ["endDate"],
  })
  .refine((d) => !d.halfDay || d.startDate === d.endDate, {
    message: "ลาครึ่งวันต้องเป็นวันเดียว",
    path: ["halfDay"],
  })
  .refine((d) => !d.halfDay || !!d.halfDayPeriod, {
    message: "เลือกช่วงเวลาลาครึ่งวัน",
    path: ["halfDayPeriod"],
  })
  .refine((d) => d.unit !== "HOUR" || !!(d.startTime && d.endTime), {
    message: "ใส่เวลาเริ่มและเวลาสิ้นสุด",
    path: ["startTime"],
  })
  .refine((d) => d.unit !== "HOUR" || !d.startTime || !d.endTime || d.endTime > d.startTime, {
    message: "เวลาสิ้นสุดต้องหลังเวลาเริ่ม",
    path: ["endTime"],
  })
  // The same two rules the server checks (features/leave/schema.ts), so the form says so before sending.
  .refine((d) => d.unit !== "HOUR" || d.startDate === d.endDate, {
    message: "ลาเป็นชั่วโมงต้องเป็นวันเดียว",
    path: ["endDate"],
  })
  .refine(
    (d) => d.unit !== "HOUR" || !d.startTime || !d.endTime || d.endTime <= d.startTime || computeLeaveHours(d.startTime, d.endTime) >= 1,
    { message: "ลาเป็นชั่วโมงได้อย่างน้อย 1 ชั่วโมง", path: ["endTime"] },
  );

type FormSchema = z.infer<typeof formSchema>;

const TYPE_ORDER: LeaveType[] = ["SICK", "PERSONAL", "ANNUAL", "UNPAID", "HOLIDAY_SWAP", "OTHER", "MATERNITY"];
const UNLIMITED_TYPES: LeaveType[] = ["UNPAID", "HOLIDAY_SWAP", "OTHER", "MATERNITY"];

/** Whole-hour presets offered by the single "ระยะเวลาลา" picker — anything
 * approaching a full 8-hour day stops making sense as "hourly" leave. */
const HOUR_OPTIONS = [1, 2, 3, 4, 5, 6, 7];
const DEFAULT_HOUR_START = "09:00";

function fmtThaiDate(iso: string) {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export function MobileLeaveForm() {
  const router = useRouter();
  const createMutation = useCreateLeave();
  const { data: balanceData } = useBalances();
  const { maternity: canMaternity } = useLeaveOptions();
  const [submitted, setSubmitted] = useState(false);
  const [lastRequest, setLastRequest] = useState<FormSchema | null>(null);
  const [routedTo, setRoutedTo] = useState<string | null>(null);

  const form = useForm<FormSchema>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      type: "SICK",
      startDate: "",
      endDate: "",
      halfDay: false,
      halfDayPeriod: undefined,
      unit: "DAY",
      startTime: "",
      endTime: "",
      reason: "",
      attachmentUrl: "",
    },
  });

  const [type, start, end, half, halfDayPeriod, unit, startTime, endTime] = form.watch([
    "type",
    "startDate",
    "endDate",
    "halfDay",
    "halfDayPeriod",
    "unit",
    "startTime",
    "endTime",
  ]);
  const showHourlyOption = canTakeHourly(type);
  // Maternity leave is whole days only: the picker offers just "เต็มวัน".
  const wholeDaysOnly = type === "MATERNITY";
  const isHourly = showHourlyOption && unit === "HOUR";
  const holidays = useLeaveHolidays(start, end);
  // The success screen counts the request that was sent, so it needs that request's holidays, not the cleared form's.
  const sentHolidays = useLeaveHolidays(lastRequest?.startDate, lastRequest?.endDate);

  // One "ระยะเวลาลา" picker standing in for what used to be three separate
  // controls (DAY/HOUR toggle, half-day checkbox, morning/afternoon picker) —
  // its value is derived from the real form fields rather than tracked
  // separately, so there is exactly one source of truth.
  const durationValue = isHourly
    ? startTime && endTime && endTime > startTime
      ? `HOUR_${Math.round(computeLeaveHours(startTime, endTime))}`
      : ""
    : half
      ? halfDayPeriod === "AFTERNOON"
        ? "HALF_AFTERNOON"
        : halfDayPeriod === "MORNING"
          ? "HALF_MORNING"
          : ""
      : "FULL_DAY";

  function onDurationChange(value: string) {
    if (value === "FULL_DAY") {
      form.setValue("unit", "DAY");
      form.setValue("halfDay", false, { shouldValidate: true });
      form.setValue("halfDayPeriod", undefined);
    } else if (value === "HALF_MORNING" || value === "HALF_AFTERNOON") {
      form.setValue("unit", "DAY");
      form.setValue("halfDay", true);
      form.setValue("halfDayPeriod", value === "HALF_MORNING" ? "MORNING" : "AFTERNOON", { shouldValidate: true });
      const sd = form.getValues("startDate");
      if (sd) form.setValue("endDate", sd);
    } else if (value.startsWith("HOUR_")) {
      const hours = Number(value.slice(5));
      form.setValue("unit", "HOUR");
      form.setValue("halfDay", false);
      form.setValue("halfDayPeriod", undefined);
      const sd = form.getValues("startDate");
      if (sd) form.setValue("endDate", sd);
      const st = form.getValues("startTime") || DEFAULT_HOUR_START;
      form.setValue("startTime", st);
      form.setValue("endTime", addHoursToTime(st, hours), { shouldValidate: true });
    }
  }

  const preview = isHourly
    ? startTime && endTime && endTime > startTime
      ? computeLeaveHours(startTime, endTime)
      : null
    : start && end && end >= start
      ? computeLeaveDays(new Date(start), new Date(end), half, holidays)
      : null;

  const balanceMap = useMemo(() => {
    const map = new Map<
      LeaveType,
      { remaining: number; total: number; remainingHours: number; totalHours: number; configured: boolean }
    >();
    for (const b of balanceData?.data ?? []) {
      map.set(b.type, {
        remaining: leaveDaysLeft(b.totalDays, b.usedDays),
        total: b.totalDays,
        remainingHours: remainingLeaveHours(b),
        totalHours: b.totalHours,
        configured: b.daysConfigured,
      });
    }
    return map;
  }, [balanceData]);

  const attachment = form.watch("attachmentUrl");
  // Sick leave used so far in the months this leave runs through: the 3rd one of a month onward needs a medical certificate.
  const { uses: sickUses, loading: sickLoading } = useSickUses(start, end);
  // The first load of the sick-leave count: wait for it so the form does not say no certificate is needed too early.
  const sickChecking = type === "SICK" && sickLoading;

  // Closing or reloading the tab with a half-filled request asks first; nothing to lose once it has been sent.
  const unsaved = form.formState.isDirty && !submitted;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  const certNeeded = needsMedicalCertificate(type, isHourly ? "HOUR" : "DAY", preview, sickUses);
  const blockedMessage = useMemo(() => {
    // Monday to Saturday is the working week and company holidays are not leave days: a request that only covers those cannot be sent.
    if (isHourly ? !!start && isLeaveFreeDay(new Date(start), holidays) : preview === 0) {
      return <>{noLeaveDayMessage(new Date(start), new Date(isHourly ? start : end), holidays)}</>;
    }
    if (certNeeded && !attachment) {
      return <>{medicalCertMessage(sickUses)}</>;
    }
    if (!preview || UNLIMITED_TYPES.includes(type) || type === "OTHER") return null;
    const bal = balanceMap.get(type);
    if (!bal) return null;
    if (isHourly) {
      if (preview > bal.remainingHours) {
        return bal.configured ? (
          <>
            {LEAVE_TYPE_LABEL[type]}เหลือ <b>{bal.remainingHours} ชม.</b> แต่ขอ <b>{preview} ชม.</b> ลดจำนวนชั่วโมง
            หรือเปลี่ยนเป็นลาไม่รับค่าจ้าง
          </>
        ) : (
          <>{LEAVE_TYPE_LABEL[type]}หมดแล้ว เปลี่ยนเป็นลาไม่รับค่าจ้าง หรือถาม HR</>
        );
      }
      return null;
    }
    if (preview > bal.remaining) {
      return bal.configured ? (
        <>
          {LEAVE_TYPE_LABEL[type]}เหลือ <b>{bal.remaining} วัน</b> แต่ขอ <b>{preview} วัน</b> ลดจำนวนวัน
          หรือเปลี่ยนเป็นลาไม่รับค่าจ้าง
        </>
      ) : (
        <>{LEAVE_TYPE_LABEL[type]}หมดแล้ว เปลี่ยนเป็นลาไม่รับค่าจ้าง หรือถาม HR</>
      );
    }
    return null;
  }, [preview, type, balanceMap, isHourly, start, end, holidays, attachment, certNeeded, sickUses]);

  /** Tells the person what is missing instead of the button silently doing nothing. */
  function onInvalid(errors: Partial<Record<keyof FormSchema, { message?: string }>>) {
    const firstKey = (Object.keys(errors) as (keyof FormSchema)[]).find((k) => errors[k]?.message);
    toast.error((firstKey && errors[firstKey]?.message) || "ยังกรอกไม่ครบ ดูช่องที่มีตัวแดง");
    // The message is also shown under its field; bring it into view and move focus to it (a screen reader reads it) once it has rendered.
    if (firstKey) {
      setTimeout(() => {
        const el = document.getElementById(`leave-err-${firstKey}`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.focus({ preventScroll: true });
      }, 60);
    }
  }

  /** The message for one field, shown right under it (the toast alone disappears and does not say which field). */
  function fieldError(...names: (keyof FormSchema)[]) {
    const name = names.find((n) => form.formState.errors[n]?.message);
    if (!name) return null;
    return (
      <p id={`leave-err-${name}`} role="alert" tabIndex={-1} className="mt-1.5 text-sm text-destructive outline-none">
        {form.formState.errors[name]?.message}
      </p>
    );
  }

  const blockedIsSunday = isHourly ? !!start && isLeaveFreeDay(new Date(start), holidays) : preview === 0;
  // The button says what is missing: the certificate is a different fix from a short balance.
  const blockedIsCert = !blockedIsSunday && certNeeded && !attachment;
  const blockedLabel = blockedIsSunday
    ? "เลือกวันอื่นก่อนส่ง"
    : blockedIsCert
      ? "แนบใบรับรองแพทย์ก่อนส่ง"
      : isHourly
        ? "ชั่วโมงลาไม่พอ แก้เวลาก่อนส่ง"
        : "วันลาไม่พอ แก้วันก่อนส่ง";

  async function onSubmit(values: FormSchema) {
    if (blockedMessage) {
      // The button stays pressable so it can answer: bring the reason into view and read it out.
      const el = document.getElementById("leave-blocked");
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.focus({ preventScroll: true });
      return;
    }
    try {
      const res = await createMutation.mutateAsync(values);
      setRoutedTo(res.data.routedTo ?? null);
      setLastRequest(values);
      setSubmitted(true);
      toast.success("ส่งคำขอลาแล้ว รอหัวหน้าอนุมัติ");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : failText("ส่งคำขอ"));
    }
  }

  if (submitted && lastRequest) {
    const wasHourly = lastRequest.unit === "HOUR";
    const days =
      !wasHourly && lastRequest.startDate && lastRequest.endDate
        ? computeLeaveDays(new Date(lastRequest.startDate), new Date(lastRequest.endDate), lastRequest.halfDay, sentHolidays)
        : null;
    const hours =
      wasHourly && lastRequest.startTime && lastRequest.endTime
        ? computeLeaveHours(lastRequest.startTime, lastRequest.endTime)
        : null;

    return (
      <MobileScreen title="ขอลา" backHref={LIST} contentClassName="p-4">
        <MobileSuccessCard
          title="ส่งคำขอลาสำเร็จ"
          subtitle="รอหัวหน้างานอนุมัติ"
          rows={[
            { label: "ประเภท", value: LEAVE_TYPE_LABEL[lastRequest.type] },
            {
              label: wasHourly ? "วันที่/เวลา" : "วันที่",
              value: wasHourly
                ? `${fmtThaiDate(lastRequest.startDate)} (${lastRequest.startTime}–${lastRequest.endTime})`
                : lastRequest.startDate === lastRequest.endDate
                  ? fmtThaiDate(lastRequest.startDate)
                  : `${fmtThaiDate(lastRequest.startDate)} – ${fmtThaiDate(lastRequest.endDate)}`,
            },
            {
              label: wasHourly ? "จำนวนชั่วโมง" : "จำนวนวัน",
              value: wasHourly
                ? hours != null
                  ? `${hours} ชม.`
                  : "-"
                : lastRequest.halfDay
                  ? `ครึ่งวัน${lastRequest.halfDayPeriod ? ` (${HALF_DAY_PERIOD_LABEL[lastRequest.halfDayPeriod]})` : ""}`
                  : days != null
                    ? `${days} วัน`
                    : "-",
            },
            ...(routedTo ? [{ label: "ส่งถึง", value: routedTo }] : []),
            { label: "สถานะ", value: "รออนุมัติ", highlight: true },
          ]}
          action={
            <MobilePrimaryButton onClick={() => router.push("/dashboard")}>
              กลับหน้าหลัก
            </MobilePrimaryButton>
          }
        />
      </MobileScreen>
    );
  }

  return (
    <MobileScreen
      title="ขอลา"
      backHref={LIST}
      contentClassName="space-y-3.5 p-4"
      footer={
        <MobileActionFooter>
          <MobilePrimaryButton
            type="submit"
            form={FORM_ID}
            disabled={createMutation.isPending || sickChecking}
          >
            {sickChecking ? "กำลังตรวจจำนวนครั้งลาป่วย…" : blockedMessage ? blockedLabel : createMutation.isPending ? "กำลังส่ง…" : "ส่งคำขอลา"}
          </MobilePrimaryButton>
        </MobileActionFooter>
      }
    >
      {blockedMessage && (
        <div id="leave-blocked" tabIndex={-1} className="outline-none">
          <MobileAlertBanner tone="danger">{blockedMessage}</MobileAlertBanner>
        </div>
      )}

      <form id={FORM_ID} onSubmit={form.handleSubmit(onSubmit, onInvalid)} className="space-y-3.5">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="mb-2.5 text-base font-semibold text-foreground">ประเภทการลา</p>
          <div className="grid grid-cols-2 gap-2">
            {TYPE_ORDER.filter((t) => t !== "MATERNITY" || canMaternity).map((t) => {
              const selected = type === t;
              const bal = balanceMap.get(t);
              const sub =
                UNLIMITED_TYPES.includes(t)
                  ? "ไม่จำกัด"
                  : !bal
                    ? "-"
                    : bal.configured
                      ? `คงเหลือ ${bal.remaining} วัน${bal.totalHours > 0 ? ` · ${bal.remainingHours} ชม.` : ""}`
                      : "ยังไม่ได้ตั้งค่า";
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    form.setValue("type", t, { shouldValidate: true });
                    // Hourly leave isn't offered for this type — fall back to
                    // a full day rather than leaving an hour-unit selection
                    // the picker below can no longer show.
                    if ((!canTakeHourly(t) || t === "MATERNITY") && (form.getValues("unit") === "HOUR" || form.getValues("halfDay"))) onDurationChange("FULL_DAY");
                  }}
                  className={cn(
                    "relative rounded-lg border-[1.5px] p-3 text-left transition active:scale-[0.99]",
                    selected
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-border bg-card text-foreground",
                  )}
                >
                  {/* A tick as well as the colour: the selection must not depend on colour alone (hard to see in sunlight). */}
                  {selected && <Check className="absolute right-2 top-2 size-4 text-primary" aria-hidden />}
                  <div className="text-base font-semibold">{LEAVE_TYPE_LABEL[t]}</div>
                  <div className="text-sm text-muted-foreground">{sub}</div>
                </button>
              );
            })}
          </div>

          <p className="mb-2 mt-4 text-base font-semibold text-foreground">ระยะเวลาลา</p>
          <label className="block rounded-lg border border-[var(--field-border)] px-3 py-2.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
            <span className="block text-sm text-muted-foreground">เลือกระยะเวลา</span>
            <select
              className="mt-0.5 w-full border-0 bg-transparent p-0 text-base font-semibold text-foreground outline-none [&_option]:bg-card [&_option]:text-foreground"
              value={durationValue}
              onChange={(e) => onDurationChange(e.target.value)}
            >
              {durationValue === "" && <option value="">เลือกระยะเวลา</option>}
              <option value="FULL_DAY">เต็มวัน</option>
              {!wholeDaysOnly && <option value="HALF_MORNING">ครึ่งวัน (ช่วงเช้า)</option>}
              {!wholeDaysOnly && <option value="HALF_AFTERNOON">ครึ่งวัน (ช่วงบ่าย)</option>}
              {showHourlyOption &&
                HOUR_OPTIONS.map((n) => (
                  <option key={n} value={`HOUR_${n}`}>
                    ลา {n} ชั่วโมง
                  </option>
                ))}
            </select>
          </label>

          {durationValue === "FULL_DAY" ? (
            <>
              <p className="mb-2 mt-3 text-base font-semibold text-foreground">ช่วงวันที่ลา</p>
              <div className="grid grid-cols-2 gap-2">
                <label className="rounded-lg border border-[var(--field-border)] px-3 py-2.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
                  <span className="block text-sm text-muted-foreground">เริ่มลา</span>
                  <DateInput
                    className="mt-0.5 h-7 [&_input[type=text]]:border-0 [&_input[type=text]]:bg-transparent [&_input[type=text]]:px-0 [&_input[type=text]]:pl-0 [&_input[type=text]]:text-base [&_input[type=text]]:font-semibold"
                    value={form.watch("startDate")}
                    onChange={(e) => {
                      const next = e.target.value;
                      form.setValue("startDate", next, { shouldValidate: true, shouldDirty: true });
                      const currentEnd = form.getValues("endDate");
                      if (!currentEnd || currentEnd < next) form.setValue("endDate", next, { shouldValidate: true });
                    }}
                  />
                </label>
                <label className="rounded-lg border border-[var(--field-border)] px-3 py-2.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
                  <span className="block text-sm text-muted-foreground">ถึงวันที่</span>
                  <DateInput
                    className="mt-0.5 h-7 [&_input[type=text]]:border-0 [&_input[type=text]]:bg-transparent [&_input[type=text]]:px-0 [&_input[type=text]]:pl-0 [&_input[type=text]]:text-base [&_input[type=text]]:font-semibold"
                    value={form.watch("endDate")}
                    onChange={(e) => form.setValue("endDate", e.target.value, { shouldValidate: true, shouldDirty: true })}
                  />
                </label>
              </div>
              {fieldError("startDate", "endDate", "halfDay", "halfDayPeriod")}
            </>
          ) : (
            <>
              <p className="mb-2 mt-3 text-base font-semibold text-foreground">วันที่ลา</p>
              <label className="block rounded-lg border border-[var(--field-border)] px-3 py-2.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
                <span className="block text-sm text-muted-foreground">วันที่</span>
                <DateInput
                  className="mt-0.5 h-7 [&_input[type=text]]:border-0 [&_input[type=text]]:bg-transparent [&_input[type=text]]:px-0 [&_input[type=text]]:pl-0 [&_input[type=text]]:text-base [&_input[type=text]]:font-semibold"
                  value={form.watch("startDate")}
                  onChange={(e) => {
                    form.setValue("startDate", e.target.value, { shouldValidate: true, shouldDirty: true });
                    form.setValue("endDate", e.target.value, { shouldValidate: true });
                  }}
                />
              </label>
              {fieldError("startDate", "endDate", "halfDay", "halfDayPeriod")}
            </>
          )}

          {isHourly && (
            <>
              <p className="mb-2 mt-3 text-base font-semibold text-foreground">เวลาเริ่ม</p>
              <label className="block rounded-lg border border-[var(--field-border)] px-3 py-2.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
                <span className="block text-sm text-muted-foreground">เวลาเริ่ม (สิ้นสุด {endTime || "-"} น.)</span>
                <TimeSelect
                  className="mt-0.5 w-full border-0 bg-transparent p-0 text-base font-semibold text-foreground outline-none"
                  {...form.register("startTime", {
                    onChange: (e) => {
                      const newStart = e.target.value as string;
                      const hours = startTime && endTime ? computeLeaveHours(startTime, endTime) : 1;
                      form.setValue("endTime", addHoursToTime(newStart, hours), { shouldValidate: true });
                    },
                  })}
                />
              </label>
              {fieldError("startTime", "endTime")}
            </>
          )}

          <p className="mb-2 mt-4 text-base font-semibold text-foreground">
            {certNeeded ? "แนบใบรับรองแพทย์ *" : "แนบไฟล์ประกอบ (ถ้ามี)"}
          </p>
          {certNeeded && !attachment && (
            <p role="alert" className="-mt-1 mb-2 text-sm text-destructive">
              {medicalCertMessage(sickUses)}
            </p>
          )}
          <FileAttachField
            value={form.watch("attachmentUrl")}
            onChange={(v) => form.setValue("attachmentUrl", v, { shouldValidate: true })}
            label="แนบใบรับรองแพทย์"
          />

          <p className="mb-2 mt-4 text-base font-semibold text-foreground">เหตุผล</p>
          <textarea
            rows={3}
            placeholder="ระบุเหตุผลการลา"
            aria-label="เหตุผลการลา"
            autoComplete="off"
            className="min-h-[72px] w-full resize-none rounded-lg border border-[var(--field-border)] bg-transparent px-3 py-2.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            {...form.register("reason")}
          />

          {half ? (
            <p className="mt-3 text-sm text-muted-foreground">
              รวมทั้งหมด{" "}
              <span className="font-semibold text-foreground">
                ครึ่งวัน{halfDayPeriod ? ` (${HALF_DAY_PERIOD_LABEL[halfDayPeriod]})` : ""}
              </span>
            </p>
          ) : (
            preview !== null && (
              <p className="mt-3 text-sm text-muted-foreground">
                รวมทั้งหมด <span className="font-semibold text-foreground">{preview}</span> {isHourly ? "ชั่วโมง" : "วัน (นับจันทร์ถึงเสาร์ ไม่นับวันอาทิตย์)"}
              </p>
            )
          )}
        </div>
      </form>
    </MobileScreen>
  );
}
