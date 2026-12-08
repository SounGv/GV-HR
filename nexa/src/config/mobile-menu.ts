import type { ComponentType, SVGProps } from "react";
import {
  RBuilding, RCalendarClock, RCalendarDays, RCalendarRange, RClipboardPen, RClock, RChart, RDownload, RFileCheck, RGauge, RGrid,
  RHandHeart, RListChecks, RMapPin, RNetwork, RPalm, RReceipt, RScan, RSettings, RShield, RSprout, RStar, RTarget, RTimer, RUser, RUserPlus, RUsersRound, RVideo,
} from "@/components/shared/real-icons";

/** Every menu item icon is fixed, full-color illustrated artwork (name-
 * matched, see gv-hr-menu-icons.md) — not a theme-recolored chip, so it's a
 * plain component that takes a pixel `size`, not a lucide-style icon whose
 * color comes from CSS. */
export type MenuIcon = ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;

export interface MobileMenuItem {
  id: string;
  label: string;
  href: string;
  icon: MenuIcon;
  permission: string;
}

export interface MobileMenuGroup {
  title: string;
  /** Category-header accent bar color, matching the same group's chip
   * color in the desktop sidebar (see NAV_GROUPS in navigation.ts). */
  accent: string;
  items: MobileMenuItem[];
}

/**
 * Personal quick modules, grouped to match the redesign's category names
 * (เวลาทำงาน / การลาและคำขอ / ประเมินและพัฒนา) — everyone sees these.
 */
export const MOBILE_EMPLOYEE_GROUPS: MobileMenuGroup[] = [
  {
    // Desktop puts น้องวีบอท first in the side menu; the phone menu had no tile, so the /ai page was only reachable by typing the URL.
    title: "ผู้ช่วย",
    accent: "#0D47A1",
    items: [
      { id: "ai", label: "น้องวีบอท", href: "/ai", icon: RStar, permission: "ai:read" },
    ],
  },
  {
    title: "เวลาทำงาน",
    accent: "#3B82F6",
    items: [
      { id: "checkin", label: "เข้างาน / ออกงาน", href: "/attendance", icon: RScan, permission: "attendance:read" },
      { id: "timeedit", label: "แก้เวลาเข้า-ออกงาน", href: "/attendance/corrections/new", icon: RClock, permission: "attendance:create" },
      { id: "shift", label: "กะการทำงาน", href: "/shifts", icon: RCalendarClock, permission: "shift:read" },
      { id: "calendar", label: "ปฏิทินองค์กร", href: "/calendar", icon: RCalendarDays, permission: "calendar:read" },
    ],
  },
  {
    title: "การลาและคำขอ",
    accent: "#22A55B",
    items: [
      { id: "leave", label: "ขอลา", href: "/leave/new", icon: RPalm, permission: "leave:read" },
      { id: "leavehistory", label: "ประวัติการลา", href: "/leave", icon: RListChecks, permission: "leave:read" },
      { id: "overtime", label: "ขอ OT", href: "/overtime/new", icon: RTimer, permission: "overtime:read" },
      { id: "expense", label: "เบิกค่าใช้จ่าย", href: "/expenses/new", icon: RReceipt, permission: "expense:read" },
      { id: "benefits", label: "สวัสดิการ", href: "/benefits", icon: RHandHeart, permission: "expense:read" },
    ],
  },
  {
    title: "ประเมินและพัฒนา",
    accent: "#F5A524",
    items: [
      { id: "kpi", label: "KPI ส่วนตัว", href: "/kpi", icon: RTarget, permission: "kpi:read" },
      { id: "appraisal-tasks", label: "งานประเมินของฉัน", href: "/appraisal/tasks", icon: RClipboardPen, permission: "notification:read" },
      { id: "appraisal-results", label: "ผลประเมินของฉัน", href: "/appraisal/my-results", icon: RChart, permission: "notification:read" },
      { id: "review", label: "ประวัติและแผนพัฒนา", href: "/performance", icon: RSprout, permission: "performance:read" },
      { id: "meeting", label: "นัดประชุม", href: "/meetings", icon: RVideo, permission: "meeting:read" },
    ],
  },
];

/**
 * The eight items the "บริการ" page shows first, as big buttons above the folded groups (ids of the items above, in this order).
 * They are looked up in the groups the account may see, so a permission or a hidden item removes its button.
 * Proposed from what staff do most (clock in, leave, OT, evaluations, calendar, meetings, benefits); the owner can swap any.
 */
export const MOBILE_FAVORITE_IDS = ["ai", "checkin", "leave", "overtime", "leavehistory", "appraisal-tasks", "calendar", "meeting", "benefits"] as const;

/**
 * Manager/HR add-on modules, grouped to match the redesign's category names
 * (พนักงานและองค์กร / รายงานและอนุมัติ / ตั้งค่าระบบ) — shown below a
 * divider, only for accounts with the relevant permissions.
 */
export const MOBILE_HR_GROUPS: MobileMenuGroup[] = [
  {
    title: "พนักงานและองค์กร",
    accent: "#6366F1",
    items: [
      { id: "emplist", label: "รายชื่อพนักงาน", href: "/employees", icon: RUsersRound, permission: "employee:read" },
      { id: "dailyemp", label: "พนักงานรายวัน", href: "/employees?employmentType=DAILY_WORKER", icon: RUser, permission: "employee:read" },
      { id: "addemp", label: "เพิ่มพนักงาน", href: "/employees/new", icon: RUserPlus, permission: "employee:create" },
      { id: "orgchart", label: "ผังองค์กร", href: "/organization?tab=chart", icon: RNetwork, permission: "employee:read" },
      { id: "appraisal-rounds", label: "รอบประเมิน", href: "/appraisal/rounds", icon: RListChecks, permission: "campaign:manage" },
      { id: "access", label: "ผู้ดูแลระบบ", href: "/admin", icon: RShield, permission: "admin:read" },
    ],
  },
  {
    // It held an approvals link and no communication item, so the name now says what is in it.
    title: "รายงานและอนุมัติ",
    accent: "#EC4899",
    items: [
      { id: "approvals", label: "เวิร์กโฟลว์อนุมัติ", href: "/workflows?tab=inbox", icon: RFileCheck, permission: "workflow:read" },
      { id: "attendanceall", label: "เข้างานทั้งบริษัท", href: "/reports?view=attendance", icon: RBuilding, permission: "report:read" },
      { id: "leaveall", label: "วันลาพนักงาน", href: "/leave?view=overview", icon: RCalendarRange, permission: "leave:approve" },
      { id: "kpiorg", label: "KPI องค์กร", href: "/kpi?view=org", icon: RGauge, permission: "kpi:read" },
      { id: "export", label: "ส่งออกรายงาน", href: "/reports", icon: RDownload, permission: "report:read" },
    ],
  },
  {
    // One group instead of "ข้อมูลระบบ" + "ระบบ" (two names people could not tell apart): the same name as the side menu's settings group.
    title: "ตั้งค่าระบบ",
    accent: "#64748B",
    items: [
      { id: "menusettings", label: "ตั้งค่าเมนูของฉัน", href: "/services?view=menu-settings", icon: RGrid, permission: "dashboard:read" },
      { id: "orgsettings", label: "ข้อมูลบริษัท", href: "/company", icon: RSettings, permission: "admin:read" },
      // Same name as the computer menu: the page sets each branch's area only. Letting one person clock in outside it is a
      // role permission (ผู้ดูแลระบบ › บทบาทและสิทธิ์), so "สิทธิ์นอกสถานที่" promised something the page cannot do.
      { id: "onsite", label: "ตั้งค่าพื้นที่ลงเวลาเข้างาน", href: "/attendance/settings", icon: RMapPin, permission: "attendance:update" },
    ],
  },
];
