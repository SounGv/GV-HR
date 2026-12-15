import {
  RBell, RBuilding, RCalendarDays, RChart, RClipboardList, RFileCheck, RGauge, RHandHeart, RListChecks, RReceipt, RSprout, RTarget, RUsers, RUsersRound,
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
    { id: "followup", label: "ต้องตามวันนี้", href: "/dashboard/follow-up", icon: RTarget, permission: "dashboard:read" },
    { id: "benmedical", label: "ค่ารักษาพยาบาล", href: "/benefits/medical", icon: RHandHeart, permission: "expense:read" },
    { id: "benloans", label: "กู้เงินบริษัท", href: "/benefits/loans", icon: RReceipt, permission: "expense:read" },
  ],
  ประเมินและพัฒนา: [
    { id: "training", label: "อบรมและพัฒนา", href: "/training", icon: RSprout, permission: "training:read" },
  ],
  พนักงานและองค์กร: [
    { id: "supervisors", label: "หัวหน้างาน", href: "/employees/supervisors", icon: RUsers, permission: "employee:read" },
    { id: "departments", label: "แผนกและตำแหน่ง", href: "/organization?tab=departments", icon: RBuilding, permission: "employee:read" },
    { id: "recruit", label: "สรรหาพนักงาน", href: "/recruitment", icon: RUsersRound, permission: "recruitment:read" },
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

/**
 * The phone menu split by role group (owner approved mock-phone-menu-by-role-v1, 16 Dec 2026). The titles say whose work the pages are:
 * งานของฉัน (every employee), หัวหน้าและทีม, งานบุคคล (HR), การเงิน, ตั้งค่าระบบ (admin), in the order of the real roles.
 *
 * The section is a label only. What an account sees is decided by the permissions ticked on its role (บทบาทและสิทธิ์): the caller keeps
 * an item when the account `can()` its permission and drops a section left empty, so nothing is hidden by role name or by a fixed list.
 * To take a page away from a role, untick its permission there. An item that is not listed below goes to "งานของฉัน" if it came from the
 * personal groups and to "งานบุคคล" if it came from the manager/HR groups, so a new menu item never disappears.
 */
export const MENU_SECTIONS: { title: string; accent: string; ids: string[] }[] = [
  {
    title: "งานของฉัน",
    accent: "#1976D2",
    ids: ["ai", "clips", "announce", "menusettings", "checkin", "timeedit", "shift", "calendar", "holiday", "leave", "leavehistory", "overtime", "expense", "benefits", "benmedical", "benloans", "followup", "appraisal-tasks", "appraisal-results", "meeting", "training", "approvals"],
  },
  { title: "หัวหน้าและทีม", accent: "#6366F1", ids: ["emplist", "orgchart", "supervisors", "leaveall", "latedaily", "attendanceall", "leavereport", "export"] },
  { title: "งานบุคคล", accent: "#EC4899", ids: ["dailyemp", "addemp", "departments", "recruit", "assets", "appraisal-rounds", "appraisalreport", "yearsetup", "entitlements"] },
  { title: "การเงิน", accent: "#22A55B", ids: ["benreport"] },
  { title: "ตั้งค่าระบบ", accent: "#64748B", ids: ["access", "orgsettings", "onsite"] },
];

/** The personal groups and the manager/HR groups, extras merged in, regrouped into MENU_SECTIONS (a section may come back empty). */
export function phoneMenuSections(employee: MobileMenuGroup[], hr: MobileMenuGroup[]): MobileMenuGroup[] {
  const sectionOf = new Map(MENU_SECTIONS.flatMap((s) => s.ids.map((id) => [id, s.title] as const)));
  const placed = new Map<string, MobileMenuItem[]>(MENU_SECTIONS.map((s) => [s.title, []]));
  const place = (items: MobileMenuItem[], fallback: string) => {
    for (const item of items) placed.get(sectionOf.get(item.id) ?? fallback)?.push(item);
  };
  place(withMoreItems(employee).flatMap((g) => g.items), "งานของฉัน");
  place(withMoreItems(hr).flatMap((g) => g.items), "งานบุคคล");
  // Keep each section in the order its ids are listed, so the menu reads the same on every phone.
  return MENU_SECTIONS.map((s) => ({
    title: s.title,
    accent: s.accent,
    items: (placed.get(s.title) ?? []).sort((a, b) => (s.ids.indexOf(a.id) + 1 || 999) - (s.ids.indexOf(b.id) + 1 || 999)),
  }));
}
