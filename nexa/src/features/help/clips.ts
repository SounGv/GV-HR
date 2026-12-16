/**
 * The training clips staff can watch. The video files sit in the company Google Drive (anyone with the link can view), and the
 * page embeds Drive's own player, so no video is stored in this app. A clip is added here once HR has checked it.
 */
export interface TrainingClip {
  id: string;
  title: string;
  summary: string;
  /** Who the clip is for, shown as a small tag. */
  who: string;
  /** Length as people say it, for example "7 นาที 40 วินาที". */
  duration: string;
  /** The Google Drive file id (the part between /d/ and /view in the share link). */
  driveId: string;
}

export const TRAINING_CLIPS: TrainingClip[] = [
  {
    id: "first-day",
    title: "เริ่มใช้งานวันแรก ขั้นที่ 1 ถึง 7",
    summary: "ติดตั้งแอป เข้าสู่ระบบครั้งแรก ลงเวลาเข้างานและออกงาน ดูประวัติ ขอแก้เวลา ขอลา และขอ OT เรียงเป็น 7 ขั้น",
    who: "ทุกคน",
    duration: "7 นาที 40 วินาที",
    driveId: "1uHQHKIGb1T9_zMMl69MfS1pRIfEkszNu",
  },
];

/** Drive's embeddable player for a file. */
export function clipEmbedUrl(driveId: string): string {
  return `https://drive.google.com/file/d/${driveId}/preview`;
}

/** The same file opened in Drive, for when the embedded player does not load. */
export function clipDriveUrl(driveId: string): string {
  return `https://drive.google.com/file/d/${driveId}/view`;
}
