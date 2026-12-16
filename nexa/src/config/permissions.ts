/**
 * GV One — Permission catalog & role presets.
 *
 * A permission key is `${module}:${action}`. This single source of truth drives:
 *   • the DB seed (Permission + Role rows),
 *   • server-side RBAC checks (`can()` in lib/auth/rbac),
 *   • the Administration → Permission Matrix UI.
 *
 * Adding a module here + reseeding is all it takes to expose it to RBAC.
 */

export const ACTIONS = ["read", "create", "update", "delete", "approve", "export", "offsite", "manage"] as const;
export type Action = (typeof ACTIONS)[number];

/** Modules mirror the product spec. `actions` narrows which verbs apply. */
export const MODULES = [
  { key: "dashboard", label: "หน้าหลัก", actions: ["read"] },
  { key: "employee", label: "พนักงาน", actions: ["read", "create", "update", "delete", "export"] },
  {
    key: "attendance",
    label: "เวลาเข้า-ออกงาน",
    // "manage" = a manager approving/viewing their OWN team's requests;
    // "approve" is deliberately kept HR-exclusive (company-wide, any team)
    // — see the Manager/HR Manager presets below and each service's
    // isHrLevel() for the split, same pattern as campaign's manage/approve.
    actions: ["read", "create", "update", "approve", "manage", "export", "offsite"],
  },
  { key: "recognition", label: "ให้กำลังใจ", actions: ["read", "create"] },
  {
    key: "leave",
    label: "การลา",
    actions: ["read", "create", "update", "delete", "approve", "manage", "export"],
  },
  {
    key: "overtime",
    label: "OT",
    actions: ["read", "create", "update", "delete", "approve", "manage", "export"],
  },
  { key: "payroll", label: "เงินเดือน", actions: ["read", "create", "update", "approve", "export"] },
  { key: "recruitment", label: "สรรหาพนักงาน", actions: ["read", "create", "update", "delete"] },
  { key: "training", label: "อบรมและพัฒนา", actions: ["read", "create", "update", "delete"] },
  { key: "performance", label: "ประเมินผลงาน", actions: ["read", "create", "update", "delete", "approve"] },
  {
    key: "campaign",
    label: "รอบประเมิน",
    // "manage" gates the admin surfaces (campaign list/detail, Question Bank,
    // templates, auto-schedules, score thresholds) separately from "read",
    // which plain employees keep so they can see + respond to their OWN
    // evaluation assignments — see requirePagePermission("campaign:manage")
    // call sites for the split.
    actions: ["read", "create", "update", "delete", "approve", "manage"],
  },
  { key: "calibration", label: "การปรับเทียบผลประเมิน", actions: ["read", "create", "update", "approve"] },
  { key: "succession", label: "แผนสืบทอดตำแหน่ง", actions: ["read", "create", "update", "delete"] },
  { key: "kpi", label: "KPI", actions: ["read", "create", "update", "delete"] },
  { key: "okr", label: "OKR", actions: ["read", "create", "update", "delete"] },
  { key: "asset", label: "ทรัพย์สิน", actions: ["read", "create", "update", "delete"] },
  { key: "shift", label: "กะการทำงาน", actions: ["read", "create", "update", "delete", "approve"] },
  { key: "calendar", label: "ปฏิทิน", actions: ["read", "create", "update", "delete"] },
  { key: "meeting", label: "นัดประชุม", actions: ["read", "create", "update", "delete"] },
  { key: "holiday", label: "วันหยุด", actions: ["read", "create", "update", "delete"] },
  { key: "expense", label: "ค่าใช้จ่าย", actions: ["read", "create", "update", "delete", "approve"] },
  { key: "workflow", label: "เวิร์กโฟลว์", actions: ["read", "create", "update", "delete"] },
  { key: "report", label: "ศูนย์รายงาน", actions: ["read", "export"] },
  { key: "notification", label: "การแจ้งเตือน", actions: ["read", "create"] },
  { key: "announcement", label: "ประกาศ", actions: ["read", "create", "update", "delete"] },
  { key: "ai", label: "น้องวีบอท", actions: ["read", "create", "attach"] },
  { key: "admin", label: "ผู้ดูแลระบบ", actions: ["read", "create", "update", "delete"] },
  { key: "developer", label: "เชื่อมต่อระบบ (API)", actions: ["read", "create", "update", "delete"] },
] as const;

export type ModuleKey = (typeof MODULES)[number]["key"];

export interface PermissionDef {
  key: string; // "employee:create"
  module: string;
  action: Action;
  label: string;
}

/** Flattened catalog of every valid permission. */
export const PERMISSIONS: PermissionDef[] = MODULES.flatMap((m) =>
  m.actions.map((action) => ({
    key: `${m.key}:${action}`,
    module: m.key,
    action: action as Action,
    label: `${m.label} — ${action}`,
  })),
);

export const ALL_PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

// ─────────────────────── Role presets ───────────────────────
// Wildcards: "*" = every permission; "module:*" = every action of a module.

export interface RolePreset {
  name: string;
  description: string;
  isSystem: boolean;
  /** Permission keys or wildcards. */
  permissions: string[];
}

/**
 * What every person needs for their own work: clock in, ask for leave and OT, claim expenses, read their own things.
 * Employee is exactly this. Manager and Finance include it too, so someone who holds only one of those roles can still
 * clock in and make their own requests (as in Favpo, where the staff menu and the approver menu share one app).
 */
export const SELF_SERVICE_PERMISSIONS: string[] = [
  "dashboard:read",
  "attendance:read",
  "attendance:create",
  // Owner, 16 Dec 2026: everyone may clock in and out away from the office (needs a reason) and start WFH.
  "attendance:offsite",
  "recognition:read",
  "leave:read",
  "leave:create",
  "overtime:read",
  "overtime:create",
  "payroll:read",
  "expense:read",
  "expense:create",
  "training:read",
  "performance:read",
  "campaign:read",
  "kpi:read",
  "okr:read",
  "holiday:read",
  "calendar:read",
  "meeting:read",
  "shift:read",
  "workflow:read",
  "notification:read",
  "announcement:read",
];

export const ROLE_PRESETS: RolePreset[] = [
  {
    name: "Super Admin",
    description: "สิทธิ์เต็มทุกโมดูล",
    isSystem: true,
    permissions: ["*"],
  },
  {
    name: "HR Manager",
    description: "จัดการงานบุคคลทั้งหมด",
    isSystem: true,
    permissions: [
      "dashboard:read",
      "employee:*",
      "attendance:*",
      "recognition:*",
      "leave:*",
      "overtime:*",
      "payroll:*",
      "recruitment:*",
      "training:*",
      "performance:*",
      "campaign:*",
      "calibration:*",
      "succession:*",
      "kpi:*",
      "okr:*",
      "asset:*",
      "shift:*",
      "calendar:*",
      "meeting:*",
      "holiday:*",
      "expense:*",
      "workflow:*",
      "report:*",
      "notification:*",
      "announcement:*",
      "ai:*",
    ],
  },
  {
    name: "Manager",
    description: "หัวหน้าทีม — ดูแลและอนุมัติทีมของตน",
    isSystem: true,
    permissions: [
      ...SELF_SERVICE_PERMISSIONS,
      "dashboard:read",
      "employee:read",
      "attendance:read",
      "attendance:manage",
      "recognition:read",
      "recognition:create",
      "leave:read",
      "leave:manage",
      "overtime:read",
      "overtime:manage",
      "performance:read",
      "performance:create",
      "performance:update",
      "campaign:read",
      "campaign:manage",
      "calibration:read",
      "kpi:read",
      "okr:read",
      "shift:read",
      "calendar:read",
      "meeting:read",
      "meeting:create",
      "meeting:update",
      "meeting:delete",
      "workflow:read",
      "report:read",
      "announcement:read",
      "ai:read",
      "ai:attach",
    ],
  },
  {
    name: "Employee",
    description: "พนักงานทั่วไป — เข้าถึงข้อมูลของตนเอง",
    isSystem: true,
    permissions: [...SELF_SERVICE_PERMISSIONS],
  },
  {
    name: "Finance",
    description: "ฝ่ายการเงิน — เงินเดือนและค่าใช้จ่าย",
    isSystem: true,
    permissions: [
      ...SELF_SERVICE_PERMISSIONS,
      "dashboard:read",
      "employee:read",
      "payroll:*",
      "expense:*",
      "report:read",
      "report:export",
    ],
  },
];

/**
 * Expand a preset's permission list (with wildcards) into concrete keys.
 */
export function expandPermissions(patterns: string[]): string[] {
  const set = new Set<string>();
  for (const pattern of patterns) {
    if (pattern === "*") {
      ALL_PERMISSION_KEYS.forEach((k) => set.add(k));
    } else if (pattern.endsWith(":*")) {
      const mod = pattern.slice(0, -2);
      PERMISSIONS.filter((p) => p.module === mod).forEach((p) => set.add(p.key));
    } else {
      set.add(pattern);
    }
  }
  return [...set];
}

/** A role as read from the database, with its permission rows. */
export interface RoleWithPermissionRows {
  name: string;
  isSystem: boolean;
  permissions: { permission: { key: string } }[];
}

/**
 * The permission keys a role really grants.
 *
 * Custom roles grant exactly their database rows. System roles (Super Admin,
 * HR Manager, Manager, Employee…) also grant everything their preset in
 * this file names: their rows were copied from the catalog when
 * the company was set up, so a permission added to the catalog later (e.g.
 * `leave:manage`) was missing from Super Admin even though its preset is "*".
 * Rows are never taken away, only topped up to what the preset says.
 */
export function rolePermissionKeys(role: RoleWithPermissionRows): string[] {
  const rows = role.permissions.map((p) => p.permission.key);
  if (!role.isSystem) return rows;
  const preset = ROLE_PRESETS.find((p) => p.name === role.name);
  if (!preset) return rows;
  return [...new Set([...rows, ...expandPermissions(preset.permissions)])];
}
