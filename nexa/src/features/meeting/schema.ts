import { z } from "zod";
import { calendarDate } from "@/lib/date-schema";

/**
 * The meeting form sends "YYYY-MM-DDTHH:mm" with no offset (a Thai wall-clock time). The server runs in UTC, so
 * reading it as-is saved 10:00 as 10:00Z = 17:00 Thai time. Offset-less values are read as Asia/Bangkok (+07:00);
 * values that already carry Z or an offset are left alone.
 */
export function asBangkokDateTime(v: unknown): unknown {
  if (typeof v !== "string") return v;
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(v) ? `${v}+07:00` : v;
}

const bangkokDateTime = (message: string) => z.preprocess(asBangkokDateTime, calendarDate({ message }));

export const MEETING_STATUSES = ["SCHEDULED", "CANCELLED"] as const;
export const MEETING_RESPONSE_STATUSES = ["PENDING", "ACCEPTED", "DECLINED"] as const;

export const meetingCreateSchema = z
  .object({
    title: z.string().trim().min(1, "ใส่หัวข้อการประชุม").max(200),
    description: z.preprocess(
      (v) => (v === "" || v == null ? undefined : v),
      z.string().trim().max(2000).optional(),
    ),
    location: z.preprocess(
      (v) => (v === "" || v == null ? undefined : v),
      z.string().trim().max(200).optional(),
    ),
    startAt: bangkokDateTime("เลือกวันและเวลาเริ่ม"),
    endAt: bangkokDateTime("เลือกวันและเวลาสิ้นสุด"),
    attendeeEmployeeIds: z.array(z.string().uuid()).min(1, "เลือกผู้เข้าร่วมอย่างน้อย 1 คน"),
  })
  .refine((d) => d.endAt > d.startAt, {
    message: "เวลาสิ้นสุดต้องหลังเวลาเริ่ม",
    path: ["endAt"],
  });
export type MeetingCreateInput = z.infer<typeof meetingCreateSchema>;

export const meetingRespondSchema = z.object({
  action: z.enum(["accept", "decline"]),
  note: z.preprocess(
    (v) => (v === "" || v == null ? undefined : v),
    z.string().trim().max(500).optional(),
  ),
});
export type MeetingRespondInput = z.infer<typeof meetingRespondSchema>;

export const meetingListQuerySchema = z.object({
  scope: z.enum(["organizer", "invitee"]).default("invitee"),
});
export type MeetingListQuery = z.infer<typeof meetingListQuerySchema>;
