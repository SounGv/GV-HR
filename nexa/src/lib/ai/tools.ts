import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/auth/rbac";
import type { AccessClaims } from "@/lib/auth/jwt";
import { getDashboardSummary } from "@/features/dashboard/service";
import { getReport } from "@/features/report/service";
import { REPORT_TYPES } from "@/features/report/schema";
import { REPORT_TYPE_PERMISSION } from "@/features/report/permissions";
import { prepareProposal } from "@/lib/ai/proposals";
import { executeReadTool, READ_TOOLS } from "@/lib/ai/read-tools";
import type { ProposalCard } from "@/features/ai/proposal";
import { checkOutput, MAX_OUTPUT_FILES } from "@/features/ai/attachments";
import { buildOutputFile, type OutFile } from "@/lib/ai/attachments-server";
import { computePayroll } from "@/features/payroll/calc";
import { displayName, fullName } from "@/lib/format";
import { employeeNameFilter } from "@/lib/ai/scope";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * Some report rows (e.g. attendance_daily's clockInPhoto/clockOutPhoto) carry
 * raw base64 data: URLs meant for a human-facing report table, not an LLM —
 * a single photo can be hundreds of KB of text, and a handful of rows is
 * enough to blow past the model's context window. Strip any data: URL value
 * before a row is ever serialized into a tool_result.
 */
function stripDataUrls<T extends Record<string, unknown>>(row: T): T {
  const out = { ...row };
  for (const key of Object.keys(out)) {
    const v = out[key];
    if (typeof v === "string" && v.startsWith("data:")) {
      (out as Record<string, unknown>)[key] = "[รูปภาพ — ไม่แสดงใน AI]";
    }
  }
  return out;
}

type Meta = { ip?: string; userAgent?: string };

/**
 * Free text another person wrote (announcement body, reasons). The model gets it inside a marker and cut short;
 * the system prompt says text inside the marker is data and never an instruction.
 */
const untrusted = (text: string | null | undefined, max = 600) => (text ? `<<ข้อความผู้ใช้: ${text.replace(/[<>]/g, " ").slice(0, max)}>>` : null);

/** Up to 6 people matching a name, nickname or code inside the asker's scope (AND, not spread: scopeWhere may be an OR filter). */
async function findPeople(companyId: string, q: string, scopeWhere: Prisma.EmployeeWhereInput | undefined, activeOnly: boolean) {
  return prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...(activeOnly ? { status: { notIn: ["RESIGNED", "TERMINATED"] as ("RESIGNED" | "TERMINATED")[] } } : {}),
      AND: [scopeWhere ?? {}, employeeNameFilter(q)],
    },
    select: { id: true, employeeCode: true, firstName: true, lastName: true, nickname: true },
    take: 6,
    orderBy: { employeeCode: "asc" },
  });
}

const manyPeople = (found: { employeeCode: string; firstName: string | null; lastName: string | null; nickname: string | null }[]) =>
  `พบหลายคน ให้ถามผู้ใช้ว่าหมายถึงคนไหน: ${found.map((e) => `${displayName(e)} (${e.employeeCode})`).join(", ")}`;

export interface NexaTool {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

/**
 * Tool definitions exposed to the model. These make the AI Assistant *grounded*: it
 * fetches real, company-scoped, permission-checked HR data instead of guessing.
 */
export const NEXA_TOOLS: NexaTool[] = [
  {
    name: "get_headcount",
    description:
      "Get the company's current headcount analytics: total employees, active, on leave, new hires this month, and the breakdown by department. Use for questions about how many people work here or department sizes.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_hr_report",
    description:
      "Get a structured HR report as rows. type=employees (roster), attendance (monthly present/late/hours per employee), leave (yearly used days by type), overtime (monthly OT hours + pay), payroll (per-period gross/deductions/net), expense (monthly approved/paid reimbursements per employee), training (one row per person per course, with date, hours and status), assets (items held by staff), recruitment (applicants per job by stage), shift (shift days per person), correction (time-correction requests per person), turnover (who joined and left in a year). Use this to summarize absences, leave, OT, payroll, expenses, or training. period is YYYY-MM for monthly reports, YYYY for leave; omit for training/current.",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: [...REPORT_TYPES] },
        period: { type: "string", description: "YYYY-MM or YYYY; omit for current period" },
      },
      required: ["type"],
      additionalProperties: false,
    },
  },
  {
    name: "search_employees",
    description: "Search employees by name, code, or email. Returns up to 20 matches with department and position.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_employee_context",
    description:
      "Get one employee's full context by name or employee code: department, position, employment type, manager, and recent performance band. Use this before generating a role-specific performance evaluation or answering questions about a specific person.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "employee name or code" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "list_recent_announcements",
    description: "List the most recent published company announcements.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "send_notification",
    description:
      "Prepare an in-app notification to an employee (by name/code/nickname) or to everyone (target='all'). This only draws a confirmation card; the user presses confirm themselves and nothing is sent before that. Use when the user asks to notify or message staff. Requires permission.",
    input_schema: {
      type: "object",
      properties: {
        target: { type: "string", description: "employee name/code, or 'all'" },
        title: { type: "string" },
        body: { type: "string" },
      },
      required: ["target", "title", "body"],
      additionalProperties: false,
    },
  },
  {
    name: "create_announcement",
    description: "Prepare a company-wide announcement. This only draws a confirmation card; the user presses confirm themselves and nothing is published before that. Use when the user asks to post/announce something. Requires permission.",
    input_schema: {
      type: "object",
      properties: { title: { type: "string" }, body: { type: "string" } },
      required: ["title", "body"],
      additionalProperties: false,
    },
  },
  {
    name: "assign_shifts",
    description:
      "Prepare a shift assignment (ตั้งกะงาน): ONE existing shift for one or more employees on one or more dates. This only draws a confirmation card; the user presses confirm themselves and nothing is saved before that. Max 100 rows (people x dates) and 40 people per card. Give either `dates` (YYYY-MM-DD list) or `from`/`to`, and optionally `weekdays` (0=Sunday..6=Saturday) to limit a range, e.g. [1,2,3,4,5] for Monday to Friday. It only uses shifts that already exist and can replace a person's shift on a date (the card says so). Requires permission.",
    input_schema: {
      type: "object",
      properties: {
        employees: { type: "array", items: { type: "string" }, description: "employee names, nicknames or codes" },
        shift: { type: "string", description: "name of an existing shift, e.g. กะเช้า" },
        dates: { type: "array", items: { type: "string" }, description: "explicit dates YYYY-MM-DD" },
        from: { type: "string", description: "range start YYYY-MM-DD (with `to`)" },
        to: { type: "string", description: "range end YYYY-MM-DD, inclusive" },
        weekdays: { type: "array", items: { type: "number" }, description: "limit a from/to range to these weekdays (0=Sunday)" },
      },
      required: ["employees", "shift"],
      additionalProperties: false,
    },
  },
  {
    name: "approve_requests",
    description:
      "Prepare the approval of pending leave requests (kind=leave) and attendance time corrections (kind=correction) by id; get the ids from list_pending_approvals first. This only draws a confirmation card; the user presses confirm themselves and nothing is approved before that. Max 20 per card. Approve only (rejecting needs a reason and is done on the request page). Overtime and unpaid leave are NOT supported because they change pay: tell the user to approve them on their own pages. The card skips requests that cannot be approved and says why. Requires approver permission; managers can only approve their own team.",
    input_schema: {
      type: "object",
      properties: {
        requests: {
          type: "array",
          items: {
            type: "object",
            properties: { kind: { type: "string", enum: ["leave", "correction"] }, id: { type: "string" } },
            required: ["kind", "id"],
            additionalProperties: false,
          },
        },
      },
      required: ["requests"],
      additionalProperties: false,
    },
  },
  {
    name: "draft_evaluation_template",
    description:
      "Prepare a DRAFT evaluation form (แบบประเมิน): sections of questions with an answer type and weight. This only draws a confirmation card; the user presses confirm themselves and a DRAFT form is saved. It is never published, never tied to an evaluation round, and never changes grade bands, rater weights or anything about pay: tell the user HR must check the weights and scales on the form page before publishing. Ask the user first what role or department is evaluated, what to measure and who rates, if that is not clear. Max 6 sections, 8 questions per section, 40 in total. answerType: NUMERIC (scale 1-5 by default), YES_NO, LETTER (A-D by default), CHOICE (needs options with label and score), LONG_TEXT or SHORT_TEXT (not scored). Weights are whole-number percentages of the total score and must add up to 100 across scored questions; leave weight out of every question to split evenly. Requires permission.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        description: { type: "string" },
        evaluationType: { type: "string", description: "short label such as annual or probation, in Thai" },
        rationale: { type: "string", description: "one or two sentences on why the form is built this way" },
        sections: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              questions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    text: { type: "string" },
                    helpText: { type: "string" },
                    answerType: { type: "string", enum: ["NUMERIC", "YES_NO", "LETTER", "CHOICE", "LONG_TEXT", "SHORT_TEXT"] },
                    options: { type: "array", items: { type: "object", properties: { label: { type: "string" }, score: { type: "number" } }, required: ["label", "score"], additionalProperties: false } },
                    weight: { type: "number", description: "whole number percent of the total score" },
                    required: { type: "boolean" },
                  },
                  required: ["text", "answerType"],
                  additionalProperties: false,
                },
              },
            },
            required: ["name", "questions"],
            additionalProperties: false,
          },
        },
      },
      required: ["name", "sections"],
      additionalProperties: false,
    },
  },
  {
    name: "adjust_leave_quota",
    description:
      "Prepare a change to leave quotas (โควตาวันลา): for named employees, set how many days they are entitled to for a paid leave type (ANNUAL, SICK, PERSONAL) in a year. This only draws a confirmation card; the user presses confirm themselves and nothing changes before that. It sets the entitlement only and never touches days already used; it cannot set a total below days already used. HR only (employee:update). Max 100 entries per card. It cannot change the company-wide default quota policy (that is HR's decision on the company page): say so if asked. year is the Gregorian year (e.g. 2026); omit for this year.",
    input_schema: {
      type: "object",
      properties: {
        year: { type: "number" },
        changes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              employee: { type: "string", description: "employee name, nickname or code" },
              type: { type: "string", enum: ["ANNUAL", "SICK", "PERSONAL"] },
              totalDays: { type: "number", description: "new total entitlement in days (0-365, one decimal at most)" },
            },
            required: ["employee", "type", "totalDays"],
            additionalProperties: false,
          },
        },
      },
      required: ["changes"],
      additionalProperties: false,
    },
  },
  {
    name: "create_file",
    description:
      "Make a spreadsheet file the user can download (xlsx with one or more sheets, or csv with one sheet), from tables you computed or summarised. Use it when the user asks for a file back, an Excel, or to export a result. The first row of each sheet is the header. Numbers should be numbers, not text. It only creates a download for the user; it changes nothing in the system. Max 3 files per reply and 20,000 cells per file. Say in your answer what the file contains.",
    input_schema: {
      type: "object",
      properties: {
        fileName: { type: "string", description: "file name without folders, e.g. late-summary" },
        format: { type: "string", enum: ["xlsx", "csv"] },
        sheets: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              rows: { type: "array", items: { type: "array", items: { type: ["string", "number", "boolean", "null"] } }, description: "rows of cells; first row is the header" },
            },
            required: ["name", "rows"],
            additionalProperties: false,
          },
        },
      },
      required: ["fileName", "format", "sheets"],
      additionalProperties: false,
    },
  },
  {
    name: "web_search",
    description:
      "Search the public internet. Use ONLY when the answer isn't available from the other tools (internal company data) — e.g. Thai labor law, government holiday announcements, market/industry benchmarks, or general HR knowledge not specific to this company. NEVER use this for questions about this company's own employees, attendance, leave, payroll, or announcements — those must come from the internal tools. When you use results from this tool, clearly tell the user the information is from the internet (not the company's internal system) and cite the source title/link.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "search query" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "calculate_payroll",
    description:
      "Calculate a Thai monthly payslip using the real payroll engine: Social Security (5%, capped 750), progressive withholding income tax, and provident fund. Provide either `employee` (name/code) to use their base salary, or `baseSalary` directly. Optional: allowances, overtime, bonus, providentFundRate (%). ALWAYS use this for any salary/tax/social-security/take-home-pay computation — never calculate it yourself.",
    input_schema: {
      type: "object",
      properties: {
        employee: { type: "string", description: "employee name or code (optional if baseSalary given)" },
        baseSalary: { type: "number" },
        allowances: { type: "number" },
        overtime: { type: "number" },
        bonus: { type: "number" },
        providentFundRate: { type: "number", description: "employee provident fund %, e.g. 3" },
      },
      additionalProperties: false,
    },
  },
  ...READ_TOOLS,
];

/**
 * Google Programmable Search (Custom Search JSON API) — real external web
 * search, distinct from every other tool here which reads this company's
 * own database. Requires GOOGLE_SEARCH_API_KEY + GOOGLE_SEARCH_CX; without
 * them this degrades gracefully (same pattern as ANTHROPIC_API_KEY/RESEND_API_KEY
 * elsewhere) so the assistant can tell the user it isn't configured instead
 * of silently failing or making something up.
 */
async function searchWeb(query: string): Promise<string> {
  const apiKey = process.env.GOOGLE_SEARCH_API_KEY;
  const cx = process.env.GOOGLE_SEARCH_CX;
  if (!apiKey || !cx) {
    return "การค้นเว็บภายนอกยังไม่ได้ตั้งค่า (ต้องมี GOOGLE_SEARCH_API_KEY และ GOOGLE_SEARCH_CX) — แจ้งผู้ดูแลระบบเพื่อเปิดใช้งาน ตอนนี้ตอบได้เฉพาะจากข้อมูลภายในบริษัทเท่านั้น";
  }
  try {
    const url = new URL("https://www.googleapis.com/customsearch/v1");
    url.searchParams.set("key", apiKey);
    url.searchParams.set("cx", cx);
    url.searchParams.set("q", query);
    url.searchParams.set("num", "5");
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) {
      return `ค้นเว็บไม่สำเร็จ (HTTP ${res.status}) — ตอบจากข้อมูลภายในบริษัทเท่าที่มีแทน`;
    }
    const data = (await res.json()) as { items?: { title: string; link: string; snippet: string }[] };
    const items = (data.items ?? []).map((i) => ({ source: "web", title: i.title, link: i.link, snippet: i.snippet }));
    if (items.length === 0) return "ไม่พบผลการค้นหาบนอินเทอร์เน็ตสำหรับคำค้นนี้";
    return JSON.stringify(items);
  } catch {
    return "ค้นเว็บไม่สำเร็จ (เชื่อมต่อไม่ได้หรือหมดเวลา) — ตอบจากข้อมูลภายในบริษัทเท่าที่มีแทน";
  }
}

/** Execute one tool call. Returns a string (JSON or message) for the tool_result. */
export async function executeTool(
  session: AccessClaims,
  name: string,
  rawInput: unknown,
  meta?: Meta,
  scopeWhere?: Prisma.EmployeeWhereInput,
  /** Cards for writes the model asked for. They are shown to the person; nothing is sent until they confirm. */
  proposals?: ProposalCard[],
  /** Files the assistant hands back; the chat route sends them to the browser. */
  files?: OutFile[],
): Promise<string> {
  const input = (rawInput ?? {}) as Record<string, unknown>;
  const companyId = session.companyId;
  const deny = (perm: string) => `ไม่ได้รับอนุญาต: ต้องมีสิทธิ์ ${perm} จึงจะใช้เครื่องมือนี้ได้`;

  try {
    switch (name) {
      case "get_headcount": {
        if (!can(session.perms, "dashboard:read") && !can(session.perms, "report:read"))
          return deny("dashboard:read");
        return JSON.stringify(await getDashboardSummary(companyId, scopeWhere));
      }

      case "get_hr_report": {
        if (!can(session.perms, "report:read")) return deny("report:read");
        // The same extra permission the Reports page asks for this type of report (pay figures, rater comments).
        const typePerm = REPORT_TYPE_PERMISSION[String(input.type)];
        if (typePerm && !can(session.perms, typePerm)) return deny(typePerm);
        // Convert the tool's period (YYYY-MM or YYYY) into a from/to date range.
        const period = typeof input.period === "string" ? input.period : undefined;
        let from: string | undefined;
        let to: string | undefined;
        if (period && /^\d{4}-\d{2}$/.test(period)) {
          const [y, m] = period.split("-").map(Number);
          from = `${period}-01`;
          to = `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
        } else if (period && /^\d{4}$/.test(period)) {
          from = `${period}-01-01`;
          to = `${period}-12-31`;
        }
        const report = await getReport(companyId, {
          type: input.type as (typeof REPORT_TYPES)[number],
          from,
          to,
          employeeWhere: scopeWhere,
          maskNoScan: true,
        });
        return JSON.stringify({
          title: report.title,
          period: report.period,
          totalRows: report.rows.length,
          rows: report.rows.slice(0, 100).map((r) => stripDataUrls(r as Record<string, unknown>)),
        });
      }

      case "search_employees": {
        if (!can(session.perms, "employee:read")) return deny("employee:read");
        const q = String(input.query ?? "");
        const items = await prisma.employee.findMany({
          where: {
            companyId,
            deletedAt: null,
            // AND (not spread) — scopeWhere may itself be an `OR` filter
            // (TEAM scope), which a sibling `OR:` key here would silently
            // overwrite via object-literal key collision.
            AND: [
              scopeWhere ?? {},
              {
                OR: [
                  { employeeCode: { contains: q, mode: "insensitive" } },
                  { firstName: { contains: q, mode: "insensitive" } },
                  { lastName: { contains: q, mode: "insensitive" } },
                ],
              },
            ],
          },
          select: {
            employeeCode: true,
            firstName: true,
            lastName: true,
            status: true,
            department: { select: { name: true } },
            position: { select: { title: true } },
          },
          take: 20,
        });
        return JSON.stringify(
          items.map((e) => ({
            code: e.employeeCode,
            name: fullName(e.firstName, e.lastName),
            department: e.department?.name ?? null,
            position: e.position?.title ?? null,
            status: e.status,
          })),
        );
      }

      case "get_employee_context": {
        if (!can(session.perms, "employee:read")) return deny("employee:read");
        const q = String(input.query ?? "").trim();
        if (!q) return "ไม่พบพนักงานที่ตรงกับคำค้น";
        const found = await findPeople(companyId, q, scopeWhere, false);
        if (found.length > 1) return manyPeople(found);
        if (found.length === 0) return "ไม่พบพนักงานที่ตรงกับคำค้น";
        const emp = await prisma.employee.findFirst({
          where: { id: found[0].id, companyId, deletedAt: null },
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            employmentType: true,
            department: { select: { name: true } },
            position: { select: { title: true, level: true } },
            manager: { select: { firstName: true, lastName: true } },
            performanceReviews: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { cycle: true, overallScore: true, band: true },
            },
          },
        });
        if (!emp) return "ไม่พบพนักงานที่ตรงกับคำค้น";
        return JSON.stringify({
          code: emp.employeeCode,
          name: fullName(emp.firstName, emp.lastName),
          department: emp.department?.name ?? null,
          position: emp.position?.title ?? null,
          level: emp.position?.level ?? null,
          employmentType: emp.employmentType,
          manager: emp.manager ? fullName(emp.manager.firstName, emp.manager.lastName) : null,
          latestReview: emp.performanceReviews[0] ?? null,
        });
      }

      case "list_recent_announcements": {
        if (!can(session.perms, "announcement:read")) return deny("announcement:read");
        const anns = await prisma.announcement.findMany({
          where: { companyId, deletedAt: null, status: "PUBLISHED" },
          orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }],
          take: 10,
          select: { title: true, body: true, authorName: true, publishedAt: true },
        });
        return JSON.stringify(anns.map((a) => ({ ...a, title: untrusted(a.title, 200), body: untrusted(a.body) })));
      }

      // Writes never run from here. They draw a confirmation card and the person
      // presses confirm (POST /api/ai/confirm), so a wrong guess by the model cannot reach anyone.
      case "send_notification":
      case "create_announcement":
      case "assign_shifts":
      case "approve_requests":
      case "draft_evaluation_template":
      case "adjust_leave_quota": {
        const { card, message } = await prepareProposal(session, name, input, scopeWhere);
        if (card) proposals?.push(card);
        return message;
      }

      case "create_file": {
        // Anyone in the chat may get a file back: it only builds a download and changes nothing.
        if (!files) return "สร้างไฟล์ไม่ได้ในโหมดนี้";
        if (files.length >= MAX_OUTPUT_FILES) return `สร้างไฟล์ได้ไม่เกิน ${MAX_OUTPUT_FILES} ไฟล์ต่อคำตอบ`;
        const check = checkOutput(input);
        if (!check.ok) return check.message;
        const file = await buildOutputFile(check);
        files.push(file);
        return `สร้างไฟล์ ${file.name} แล้ว ผู้ใช้จะเห็นปุ่มดาวน์โหลดใต้คำตอบ ให้บอกสั้นๆ ว่าไฟล์มีอะไรบ้าง`;
      }

      case "web_search": {
        if (!can(session.perms, "ai:read")) return deny("ai:read");
        const query = String(input.query ?? "").trim();
        if (!query) return "ระบุคำค้นหา";
        return searchWeb(query);
      }

      case "calculate_payroll": {
        if (!can(session.perms, "payroll:create") && !can(session.perms, "payroll:approve")) return deny("payroll:approve");
        let base = num(input.baseSalary);
        let who: string | null = null;
        if (input.employee) {
          const q = String(input.employee).trim();
          if (!q) return "ไม่พบพนักงานที่ตรงกับคำค้น";
          // Resigned people are left out: a name shared with a former colleague must not pick their salary.
          const found = await findPeople(companyId, q, scopeWhere, true);
          if (found.length > 1) return manyPeople(found);
          if (found.length === 0) return "ไม่พบพนักงานที่ตรงกับคำค้น";
          const emp = await prisma.employee.findFirst({
            where: { id: found[0].id, companyId, deletedAt: null },
            select: { firstName: true, lastName: true, baseSalary: true },
          });
          if (!emp) return "ไม่พบพนักงานที่ตรงกับคำค้น";
          if (emp.baseSalary == null) return "พนักงานคนนี้ยังไม่ได้กำหนดเงินเดือนฐานในระบบ";
          base = Number(emp.baseSalary);
          who = fullName(emp.firstName, emp.lastName);
        }
        if (base == null) return "ระบุพนักงาน (employee) หรือเงินเดือนฐาน (baseSalary)";
        const comp = computePayroll({
          baseSalary: base,
          allowances: num(input.allowances),
          overtime: num(input.overtime),
          bonus: num(input.bonus),
          providentFundRate: num(input.providentFundRate),
        });
        return JSON.stringify({ employee: who, currency: "THB", ...comp });
      }

      default: {
        const read = await executeReadTool(session, name, input, scopeWhere);
        return read ?? `ไม่รู้จักเครื่องมือ: ${name}`;
      }
    }
  } catch (err) {
    return `เกิดข้อผิดพลาดในการเรียกข้อมูล: ${err instanceof Error ? err.message : "unknown"}`;
  }
}

/**
 * NEXA_TOOLS's `input_schema` shape is already Anthropic's native tool format
 * — no conversion needed. Pass NEXA_TOOLS directly as the `tools` array to
 * the Messages API.
 */
