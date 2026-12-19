export interface MobileRouteMeta {
  title: string;
  backHref?: string;
  /** Back goes to the page the user came from (home, notifications, a list); `backHref` is only the fallback. */
  preferHistory?: boolean;
}

type RoutePattern = {
  pattern: RegExp;
  meta: MobileRouteMeta;
};

/** Pages that ship a dedicated mobile layout (no auto shell). */
export const MOBILE_CUSTOM_PATHS = new Set([
  "/dashboard",
  "/services",
  "/profile",
  "/leave",
  "/leave/new",
  "/attendance",
  "/requests",
  "/payroll",
  "/performance",
]);

// Pages that are a tab of the bottom bar (or open from the home quick menu) go back to the home page, not to the services list.
const EXACT: Record<string, MobileRouteMeta> = {
  "/ai": { title: "น้องวีบอท", backHref: "/dashboard" },
  "/ai/settings": { title: "ตั้งค่าน้องวีบอท", backHref: "/ai" },
  "/ai-evaluation": { title: "AI ประเมินผล", backHref: "/ai" },
  "/announcements": { title: "ประกาศและแจ้งเตือน", backHref: "/services" },
  "/announcements/new": { title: "สร้างประกาศ", backHref: "/announcements" },
  "/assets": { title: "เอกสารและทรัพย์สิน", backHref: "/services" },
  "/assets/new": { title: "เพิ่มทรัพย์สิน", backHref: "/assets" },
  "/attendance/settings": { title: "ตั้งค่าพื้นที่ลงเวลาเข้างาน", backHref: "/services" },
  "/attendance/corrections": { title: "แก้เวลาเข้า-ออกงาน", backHref: "/attendance" },
  "/attendance/corrections/new": { title: "ขอแก้เวลา", backHref: "/attendance/corrections" },
  "/profile/line-confirm": { title: "เชื่อมต่อ LINE", backHref: "/profile" },
  "/admin": { title: "ผู้ดูแลระบบ", backHref: "/services" },
  "/admin/roles/new": { title: "สร้างบทบาท", backHref: "/admin" },
  "/branches": { title: "สาขา", backHref: "/company" },
  "/branches/new": { title: "เพิ่มสาขา", backHref: "/branches" },
  "/calendar": { title: "ปฏิทินองค์กร", backHref: "/dashboard" },
  "/calendar/events/new": { title: "สร้างกิจกรรม", backHref: "/calendar" },
  "/coming-soon": { title: "เร็วๆ นี้", backHref: "/services" },
  "/company": { title: "ข้อมูลบริษัท", backHref: "/services" },
  "/cost-centers": { title: "ศูนย์ต้นทุน", backHref: "/company" },
  "/cost-centers/new": { title: "เพิ่มศูนย์ต้นทุน", backHref: "/cost-centers" },
  "/dashboard/follow-up": { title: "ต้องตามวันนี้", backHref: "/dashboard" },
  "/dashboard/attendance": { title: "การเข้างานวันนี้", backHref: "/dashboard" },
  "/dashboard/attendance/watch": { title: "ควรติดตาม", backHref: "/dashboard/attendance" },
  "/employees": { title: "รายชื่อพนักงาน", backHref: "/dashboard" },
  "/employees/new": { title: "เพิ่มพนักงาน", backHref: "/employees" },
  "/employees/supervisors": { title: "หัวหน้างาน", backHref: "/employees" },
  "/appraisal/report": { title: "รายงานประเมิน", backHref: "/reports" },
  "/employees/import": { title: "นำเข้าพนักงาน", backHref: "/employees" },
  "/expenses": { title: "เบิกค่าใช้จ่าย", backHref: "/services" },
  "/expenses/new": { title: "เบิกค่าใช้จ่าย", backHref: "/expenses" },
  "/holidays": { title: "วันหยุด", backHref: "/services" },
  "/holidays/new": { title: "เพิ่มวันหยุด", backHref: "/holidays" },
  "/integrations": { title: "การเชื่อมต่อระบบ", backHref: "/services" },
  "/kpi": { title: "KPI ส่วนตัว", backHref: "/services" },
  "/notifications": { title: "การแจ้งเตือน", backHref: "/dashboard" },
  "/kpi/new": { title: "สร้าง KPI", backHref: "/kpi" },
  "/meetings": { title: "นัดประชุม", backHref: "/services" },
  "/meetings/new": { title: "นัดประชุมใหม่", backHref: "/meetings" },
  "/organization": { title: "แผนกและตำแหน่ง", backHref: "/services" },
  "/organization/departments/new": { title: "เพิ่มแผนก", backHref: "/organization" },
  "/organization/positions/new": { title: "เพิ่มตำแหน่ง", backHref: "/organization" },
  "/overtime": { title: "OT", backHref: "/requests" },
  "/overtime/new": { title: "ขอ OT", backHref: "/requests" },
  "/performance": { title: "ประเมินผล", backHref: "/dashboard" },
  "/appraisal": { title: "จัดการประเมิน", backHref: "/services" },
  "/benefits": { title: "สวัสดิการ", backHref: "/services" },
  "/benefits/medical": { title: "ค่ารักษาพยาบาล", backHref: "/benefits" },
  // Opened from the home quick menu as well as from the medical list, so back goes to whichever it was.
  "/benefits/medical/new": { title: "เบิกค่ารักษา", backHref: "/benefits/medical", preferHistory: true },
  "/benefits/loans": { title: "กู้เงินบริษัท", backHref: "/benefits" },
  "/benefits/loans/new": { title: "ขอกู้เงิน", backHref: "/benefits/loans" },
  "/benefits/history": { title: "ประวัติสวัสดิการ", backHref: "/benefits" },
  "/benefits/report": { title: "รายงานสวัสดิการ", backHref: "/benefits" },
  "/help": { title: "คู่มือการใช้งาน", backHref: "/services" },
  "/help/clips": { title: "คลิปสอนใช้งาน", backHref: "/services" },
  "/import": { title: "นำเข้าข้อมูล", backHref: "/services" },
  "/notifications/new": { title: "ส่งการแจ้งเตือน", backHref: "/notifications" },
  "/performance/competencies/matrix": { title: "เมทริกซ์สมรรถนะ", backHref: "/performance/competencies" },
  "/performance/settings/thresholds": { title: "เกณฑ์การประเมิน", backHref: "/performance" },
  "/leave/year-setup": { title: "ตั้งสิทธิ์ลาปีใหม่", backHref: "/leave" },
  "/leave/entitlements": { title: "สิทธิ์ลารายคน", backHref: "/leave" },
  "/appraisal/forms": { title: "แบบประเมิน", backHref: "/services" },
  "/appraisal/settings": { title: "ตั้งค่าการประเมิน", backHref: "/services" },
  "/appraisal/kpi": { title: "KPI จากเวลาทำงาน", backHref: "/services" },
  "/appraisal/my-results": { title: "ผลประเมินของฉัน", backHref: "/services", preferHistory: true },
  "/appraisal/rounds": { title: "รอบประเมิน", backHref: "/services" },
  "/appraisal/recurring": { title: "รอบอัตโนมัติ", backHref: "/appraisal/rounds" },
  "/appraisal/tasks": { title: "งานประเมินของฉัน", backHref: "/dashboard" },
  "/performance/new": { title: "สร้างรอบประเมิน", backHref: "/performance" },
  "/performance/competencies": { title: "สมรรถนะ", backHref: "/performance" },
  "/performance/competencies/new": { title: "เพิ่มสมรรถนะ", backHref: "/performance/competencies" },
  "/performance/competencies/categories/new": { title: "เพิ่มหมวดสมรรถนะ", backHref: "/performance/competencies" },
  "/performance/campaigns/new": { title: "สร้างรอบประเมิน", backHref: "/performance" },
  "/performance/campaigns/schedules": { title: "ตารางประเมิน", backHref: "/performance" },
  "/performance/campaigns/schedules/new": { title: "สร้างตารางประเมิน", backHref: "/performance/campaigns/schedules" },
  "/performance/succession/new": { title: "แผนทดแทน", backHref: "/performance" },
  "/recruitment": { title: "สรรหาพนักงาน", backHref: "/services" },
  "/recruitment/jobs/new": { title: "เปิดตำแหน่ง", backHref: "/recruitment" },
  "/recruitment/candidates/new": { title: "เพิ่มผู้สมัคร", backHref: "/recruitment" },
  "/reports": { title: "รายงาน", backHref: "/services" },
  "/shifts": { title: "กะการทำงาน", backHref: "/services" },
  "/shifts/templates/new": { title: "สร้างเทมเพลตกะ", backHref: "/shifts" },
  "/training": { title: "อบรมและพัฒนา", backHref: "/services" },
  "/training/new": { title: "สร้างหลักสูตร", backHref: "/training" },
  "/workflows": { title: "เวิร์กโฟลว์อนุมัติ", backHref: "/services" },
  "/workflows/new": { title: "สร้างเวิร์กโฟลว์", backHref: "/workflows" },
  "/workflows/requests/new": { title: "ส่งคำขออนุมัติ", backHref: "/workflows" },
};

const PATTERNS: RoutePattern[] = [
  { pattern: /^\/benefits\/loans\/[^/]+$/, meta: { title: "รายละเอียดเงินกู้", backHref: "/benefits/loans" } },
  { pattern: /^\/admin\/users\/[^/]+\/ai-access$/, meta: { title: "สิทธิ์ AI", backHref: "/admin" } },
  { pattern: /^\/appraisal\/forms\/[^/]+$/, meta: { title: "แก้ไขแบบประเมิน", backHref: "/appraisal/forms" } },
  { pattern: /^\/appraisal\/rounds\/[^/]+\/fill\/[^/]+$/, meta: { title: "กรอกแทนผู้ประเมิน", backHref: "/appraisal/rounds" } },
  { pattern: /^\/appraisal\/rounds\/[^/]+\/review$/, meta: { title: "ทบทวนผล", backHref: "/appraisal/rounds" } },
  { pattern: /^\/appraisal\/rounds\/[^/]+\/people\/[^/]+$/, meta: { title: "ผลรายคน", backHref: "/appraisal/rounds" } },
  { pattern: /^\/appraisal\/rounds\/[^/]+$/, meta: { title: "รอบประเมิน", backHref: "/appraisal/rounds" } },
  // Opened from the home card, a notification or the task list — go back to whichever it was.
  { pattern: /^\/appraisal\/tasks\/[^/]+$/, meta: { title: "ทำแบบประเมิน", backHref: "/appraisal/tasks", preferHistory: true } },
  { pattern: /^\/employees\/[^/]+\/account$/, meta: { title: "บัญชีผู้ใช้", backHref: "/employees" } },
  { pattern: /^\/employees\/[^/]+\/edit$/, meta: { title: "แก้ไขพนักงาน", backHref: "/employees" } },
  { pattern: /^\/employees\/[^/]+\/evaluation-history$/, meta: { title: "ประวัติการประเมิน", backHref: "/employees", preferHistory: true } },
  { pattern: /^\/employees\/[^/]+\/recognize$/, meta: { title: "ให้กำลังใจ", backHref: "/employees" } },
  { pattern: /^\/employees\/[^/]+$/, meta: { title: "โปรไฟล์พนักงาน", backHref: "/employees" } },
  { pattern: /^\/admin\/users\/[^/]+\/roles$/, meta: { title: "กำหนดบทบาท", backHref: "/admin" } },
  { pattern: /^\/payroll\/[^/]+$/, meta: { title: "รายละเอียดสลิป", backHref: "/payroll" } },
  { pattern: /^\/leave\/[^/]+$/, meta: { title: "รายละเอียดการลา", backHref: "/leave" } },
  { pattern: /^\/meetings\/[^/]+$/, meta: { title: "รายละเอียดการประชุม", backHref: "/meetings" } },
  { pattern: /^\/overtime\/[^/]+$/, meta: { title: "รายละเอียด OT", backHref: "/overtime" } },
  { pattern: /^\/attendance\/corrections\/[^/]+$/, meta: { title: "รายละเอียดคำขอแก้เวลา", backHref: "/attendance/corrections" } },
  { pattern: /^\/expenses\/[^/]+$/, meta: { title: "รายละเอียดเบิกจ่าย", backHref: "/expenses" } },
  { pattern: /^\/kpi\/[^/]+\/progress$/, meta: { title: "บันทึกความคืบหน้า KPI", backHref: "/kpi" } },
  { pattern: /^\/kpi\/[^/]+\/edit$/, meta: { title: "แก้ไข KPI", backHref: "/kpi" } },
  { pattern: /^\/kpi\/[^/]+$/, meta: { title: "รายละเอียด KPI", backHref: "/kpi" } },
  { pattern: /^\/performance\/[^/]+\/edit$/, meta: { title: "แก้ไขการประเมิน", backHref: "/performance" } },
  { pattern: /^\/performance\/[^/]+$/, meta: { title: "รายละเอียดการประเมิน", backHref: "/performance" } },
  { pattern: /^\/performance\/campaigns\/[^/]+\/edit$/, meta: { title: "แก้ไขรอบประเมิน", backHref: "/performance" } },
  { pattern: /^\/performance\/campaigns\/[^/]+\/participants\/[^/]+$/, meta: { title: "ผู้เข้าร่วมประเมิน", backHref: "/performance", preferHistory: true } },
  { pattern: /^\/performance\/campaigns\/[^/]+$/, meta: { title: "รอบประเมิน", backHref: "/performance" } },
  { pattern: /^\/performance\/campaigns\/schedules\/[^/]+\/edit$/, meta: { title: "แก้ไขตารางประเมิน", backHref: "/performance/campaigns/schedules" } },
  { pattern: /^\/performance\/competencies\/categories\/[^/]+\/edit$/, meta: { title: "แก้ไขหมวดสมรรถนะ", backHref: "/performance/competencies" } },
  { pattern: /^\/performance\/competencies\/[^/]+\/edit$/, meta: { title: "แก้ไขสมรรถนะ", backHref: "/performance/competencies" } },
  { pattern: /^\/performance\/succession\/[^/]+\/edit$/, meta: { title: "แก้ไขแผนทดแทน", backHref: "/performance" } },
  { pattern: /^\/performance\/succession\/[^/]+$/, meta: { title: "แผนทดแทน", backHref: "/performance" } },
  { pattern: /^\/workflows\/requests\/[^/]+$/, meta: { title: "รายละเอียดคำขอ", backHref: "/workflows" } },
  { pattern: /^\/workflows\/[^/]+\/edit$/, meta: { title: "แก้ไขเวิร์กโฟลว์", backHref: "/workflows" } },
  { pattern: /^\/recruitment\/jobs\/[^/]+\/edit$/, meta: { title: "แก้ไขตำแหน่ง", backHref: "/recruitment" } },
  { pattern: /^\/recruitment\/jobs\/[^/]+$/, meta: { title: "รายละเอียดตำแหน่ง", backHref: "/recruitment" } },
  { pattern: /^\/recruitment\/candidates\/[^/]+\/edit$/, meta: { title: "แก้ไขผู้สมัคร", backHref: "/recruitment" } },
  { pattern: /^\/recruitment\/candidates\/[^/]+$/, meta: { title: "ผู้สมัคร", backHref: "/recruitment" } },
  { pattern: /^\/training\/[^/]+\/edit$/, meta: { title: "แก้ไขหลักสูตร", backHref: "/training" } },
  { pattern: /^\/training\/[^/]+$/, meta: { title: "รายละเอียดหลักสูตร", backHref: "/training" } },
  { pattern: /^\/shifts\/templates\/[^/]+\/edit$/, meta: { title: "แก้ไขเทมเพลตกะ", backHref: "/shifts" } },
  { pattern: /^\/announcements\/[^/]+\/edit$/, meta: { title: "แก้ไขประกาศ", backHref: "/announcements" } },
  { pattern: /^\/announcements\/[^/]+$/, meta: { title: "รายละเอียดประกาศ", backHref: "/announcements" } },
  { pattern: /^\/assets\/[^/]+\/edit$/, meta: { title: "แก้ไขทรัพย์สิน", backHref: "/assets" } },
  { pattern: /^\/assets\/[^/]+$/, meta: { title: "รายละเอียดทรัพย์สิน", backHref: "/assets" } },
  { pattern: /^\/holidays\/[^/]+\/edit$/, meta: { title: "แก้ไขวันหยุด", backHref: "/holidays" } },
  { pattern: /^\/holidays\/[^/]+$/, meta: { title: "รายละเอียดวันหยุด", backHref: "/holidays" } },
  { pattern: /^\/branches\/[^/]+\/qr$/, meta: { title: "QR ลงเวลาเข้างาน", backHref: "/branches" } },
  { pattern: /^\/branches\/[^/]+\/edit$/, meta: { title: "แก้ไขสาขา", backHref: "/branches" } },
  { pattern: /^\/cost-centers\/[^/]+\/edit$/, meta: { title: "แก้ไขศูนย์ต้นทุน", backHref: "/cost-centers" } },
  { pattern: /^\/organization\/departments\/[^/]+\/edit$/, meta: { title: "แก้ไขแผนก", backHref: "/organization" } },
  { pattern: /^\/organization\/positions\/[^/]+\/edit$/, meta: { title: "แก้ไขตำแหน่ง", backHref: "/organization" } },
  { pattern: /^\/calendar\/events\/[^/]+\/edit$/, meta: { title: "แก้ไขกิจกรรม", backHref: "/calendar" } },
  { pattern: /^\/integrations\/[^/]+$/, meta: { title: "การเชื่อมต่อ", backHref: "/integrations" } },
];

export function isMobileCustomPath(pathname: string): boolean {
  return MOBILE_CUSTOM_PATHS.has(pathname);
}

export function resolveMobileRoute(pathname: string, searchParams?: URLSearchParams): MobileRouteMeta {
  if (pathname === "/coming-soon" && searchParams?.get("title")) {
    return { title: searchParams.get("title")!, backHref: "/services" };
  }

  if (pathname === "/services" && searchParams?.get("view") === "menu-settings") {
    return { title: "ตั้งค่าเมนูของฉัน", backHref: "/services" };
  }

  if (pathname === "/leave" && searchParams?.get("view") === "overview") {
    return { title: "วันลาพนักงาน", backHref: "/services" };
  }

  // The same page under the name of the menu that opened it (ผังองค์กร or แผนกและตำแหน่ง).
  if (pathname === "/organization" && searchParams?.get("tab") === "chart") {
    return { title: "ผังองค์กร", backHref: "/services" };
  }

  if (pathname === "/kpi" && searchParams?.get("view") === "org") {
    return { title: "KPI องค์กร", backHref: "/services" };
  }

  if (pathname === "/reports" && searchParams?.get("view") === "attendance") {
    return { title: "สรุปการลงเวลารายเดือน", backHref: "/services" };
  }

  const exact = EXACT[pathname];
  if (exact) return exact;

  for (const { pattern, meta } of PATTERNS) {
    if (pattern.test(pathname)) return meta;
  }

  // A page with no entry above: a neutral title, never the raw URL segment ("new", "ai-access").
  // scripts/check-mobile-route-titles.mjs fails the build check when a page ends up here.
  return { title: "GV One", backHref: "/services" };
}
