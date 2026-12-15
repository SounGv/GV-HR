import {
  RBell, RBuilding, RCalendarDays, RChart, RClipboardList, RFileCheck, RGauge, RHandHeart, RListChecks, RReceipt, RSprout, RTarget, RUsers,
} from "@/components/shared/real-icons";
import type { MobileMenuGroup, MobileMenuItem } from "./mobile-menu";

/**
 * Pages the computer menu has and the phone menu did not (menu review, Dec 2026). Each one keeps the computer menu's name and
 * permission, and sits in the phone group that matches the computer group it came from. The page icon comes from the link
 * (nav-icon-art.ts), so the `icon` here is only the fallback and the picture in "ตั้งค่าเมนูของฉัน".
 *
 * Left out on purpose:
 * - ประวัติสวัสดิการของฉัน: the สวัสดิการ tile already opens it (its link falls back to the same page and icon).
 * - สรุปผลประเมิน: its computer rule is "can read reports and is not HR", which the phone menu's plain permission check cannot say.
 * - สรรหาพนักงาน: its icon is the one เพิ่มพนักงาน already uses on the phone, and one icon means one thing. Add it with a picture of its own.
 * - สาขา, ศูนย์ต้นทุน, นำเข้าข้อมูล, บันทึกการใช้งานและการนำเข้า, การเชื่อมต่อระบบ: setup pages used on a computer. The บริการ page says so.
 *
 * The groups are keyed by title so this file never edits mobile-menu.ts.
 */
export const MOBILE_MORE_ITEMS: Record<string, MobileMenuItem[]> = {
  ผู้ช่วย: [
    { id: "announce", label: "ประกาศและแจ้งเตือน", href: "/announcements", icon: RBell, permission: "announcement:read" },
  ],
  เวลาทำงาน: [
    { id: "holiday", label: "วันหยุด", href: "/holidays", icon: RCalendarDays, permission: "holiday:read" },
    { id: "latedaily", label: "ดูมาสาย / ขาดงานรายวัน", href: "/reports?view=attendance_daily", icon: RGauge, permission: "report:read" },
  ],
  การลาและคำขอ: [
    { id: "followup", label: "ต้องตามวันนี้", href: "/dashboard/follow-up", icon: RTarget, permission: "leave:read" },
    { id: "benmedical", label: "ค่ารักษาพยาบาล", href: "/benefits/medical", icon: RHandHeart, permission: "expense:read" },
    { id: "benloans", label: "กู้เงินบริษัท", href: "/benefits/loans", icon: RReceipt, permission: "expense:read" },
  ],
  ประเมินและพัฒนา: [
    { id: "training", label: "อบรมและพัฒนา", href: "/training", icon: RSprout, permission: "training:read" },
  ],
  พนักงานและองค์กร: [
    { id: "supervisors", label: "หัวหน้างาน", href: "/employees/supervisors", icon: RUsers, permission: "employee:read" },
    { id: "departments", label: "แผนกและตำแหน่ง", href: "/organization?tab=departments", icon: RBuilding, permission: "employee:read" },
    { id: "assets", label: "เอกสารและทรัพย์สิน", href: "/assets", icon: RClipboardList, permission: "asset:read" },
  ],
  รายงานและอนุมัติ: [
    { id: "leavereport", label: "รายงานการลา", href: "/reports?view=leave", icon: RChart, permission: "report:read" },
    { id: "appraisalreport", label: "รายงานประเมิน", href: "/appraisal/report", icon: RChart, permission: "campaign:update" },
    { id: "benreport", label: "รายงานสวัสดิการ", href: "/benefits/report", icon: RChart, permission: "expense:approve" },
  ],
  ตั้งค่าระบบ: [
    { id: "yearsetup", label: "ตั้งสิทธิ์ลาปีใหม่", href: "/leave/year-setup", icon: RListChecks, permission: "employee:update" },
    { id: "entitlements", label: "สิทธิ์ลารายคน", href: "/leave/entitlements", icon: RFileCheck, permission: "employee:update" },
  ],
};

/** The groups with the extra items added at the end of the group of the same title. Groups it has no extras for come back as they were. */
export function withMoreItems(groups: MobileMenuGroup[]): MobileMenuGroup[] {
  return groups.map((g) => {
    const more = MOBILE_MORE_ITEMS[g.title];
    return more ? { ...g, items: [...g.items, ...more.filter((m) => !g.items.some((i) => i.id === m.id || i.href === m.href))] } : g;
  });
}
