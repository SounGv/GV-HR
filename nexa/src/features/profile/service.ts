import { Prisma } from "@prisma/client";
import { requireEmployeeId as requireEmployee } from "@/lib/auth/employee";
import { getLineBotBasicId, lineChatWithTextUrl } from "@/lib/integrations/line";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/audit";
import { BadRequest, NotFound } from "@/lib/api/errors";
import type { SessionUser } from "@/lib/auth/session";
import { generateLinkCode, LINE_LINK_CODE_TTL_MS } from "@/lib/integrations/line";
import { verifyLineLinkToken } from "@/lib/auth/jwt";
import type { SelfProfileInput } from "./schema";

const profileSelect = {
  id: true,
  employeeCode: true,
  firstName: true,
  lastName: true,
  nickname: true,
  email: true,
  phone: true,
  avatarUrl: true,
  gender: true,
  dateOfBirth: true,
  nationalId: true,
  maritalStatus: true,
  addressLine: true,
  subDistrict: true,
  district: true,
  province: true,
  postalCode: true,
  country: true,
  bankName: true,
  bankAccountNo: true,
  bankBranch: true,
  emergencyContactName: true,
  emergencyContactPhone: true,
  emergencyContactRelation: true,
  status: true,
  hireDate: true,
  department: { select: { name: true } },
  position: { select: { title: true } },
  branch: { select: { name: true } },
  lineUserId: true,
  lineLinkCode: true,
  lineLinkCodeExpiresAt: true,
  lineConsentAt: true,
  updatedAt: true,
} satisfies Prisma.EmployeeSelect;

type Meta = { ip?: string; userAgent?: string };

function maskAccount(v: string | null | undefined) {
  return v ? `****${v.slice(-4)}` : null;
}

function requireEmployeeId(session: SessionUser): string {
  return requireEmployee(session, "บัญชีนี้ไม่ได้ผูกกับข้อมูลพนักงาน จึงแก้ไขโปรไฟล์ไม่ได้");
}

export async function getMyProfile(session: SessionUser) {
  const employeeId = requireEmployeeId(session);
  const emp = await prisma.employee.findFirst({
    where: { id: employeeId, companyId: session.companyId, deletedAt: null },
    select: profileSelect,
  });
  if (!emp) throw NotFound("ไม่พบข้อมูลพนักงานของคุณ");
  return emp;
}

export async function updateMyProfile(
  session: SessionUser,
  input: SelfProfileInput,
  meta?: Meta,
) {
  const employeeId = requireEmployeeId(session);
  const { dateOfBirth, ...rest } = input;

  // Read the payout account first so a change to it can be traced in the audit row.
  const before = await prisma.employee.findFirst({
    where: { id: employeeId, companyId: session.companyId, deletedAt: null },
    select: { bankName: true, bankAccountNo: true },
  });

  // Scope the write to the caller's own record + company (defense in depth).
  const result = await prisma.employee.updateMany({
    where: { id: employeeId, companyId: session.companyId, deletedAt: null },
    data: {
      ...rest,
      // Only touch the date when it was sent: undefined = leave it, null (cleared) = remove it.
      ...(dateOfBirth !== undefined ? { dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null } : {}),
      updatedById: session.sub,
    },
  });
  if (result.count === 0) throw NotFound("ไม่พบข้อมูลพนักงานของคุณ");

  const bankChanged =
    before != null &&
    ((input.bankName !== undefined && input.bankName !== before.bankName) ||
      (input.bankAccountNo !== undefined && input.bankAccountNo !== before.bankAccountNo));
  await writeAudit({
    companyId: session.companyId,
    actorUserId: session.sub,
    action: "profile.update_self",
    entity: "Employee",
    entityId: employeeId,
    // Account numbers are masked to the last 4 digits so the audit list does not expose them.
    ...(before && bankChanged
      ? {
          before: { bankName: before.bankName, bankAccountNo: maskAccount(before.bankAccountNo) },
          after: {
            bankName: input.bankName ?? before.bankName,
            bankAccountNo: maskAccount(input.bankAccountNo !== undefined ? input.bankAccountNo : before.bankAccountNo),
          },
        }
      : {}),
    ...meta,
  });

  return prisma.employee.findUniqueOrThrow({ where: { id: employeeId }, select: profileSelect });
}

/** Issues a short-lived code the employee sends to the company's LINE OA to link their account. */
export async function generateMyLineLinkCode(session: SessionUser) {
  const employeeId = requireEmployeeId(session);
  const expiresAt = new Date(Date.now() + LINE_LINK_CODE_TTL_MS);

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateLinkCode();
    try {
      await prisma.employee.update({
        where: { id: employeeId },
        data: { lineLinkCode: code, lineLinkCodeExpiresAt: expiresAt },
      });
      // Opens LINE on the bot's chat with the code typed in: one tap on send links the account.
      const basicId = await getLineBotBasicId();
      return { code, expiresAt: expiresAt.toISOString(), chatUrl: basicId ? lineChatWithTextUrl(basicId, code) : null };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue; // code collision, retry
      throw err;
    }
  }
  throw BadRequest("สร้างรหัสเชื่อมต่อไม่สำเร็จ ลองใหม่ ถ้ายังไม่ได้ แจ้ง HR");
}

export async function unlinkMyLine(session: SessionUser, meta?: Meta) {
  const employeeId = requireEmployeeId(session);
  await prisma.employee.update({
    where: { id: employeeId },
    data: { lineUserId: null, lineLinkCode: null, lineLinkCodeExpiresAt: null, lineConsentAt: null, lineLinkedAt: null },
  });
  await writeAudit({
    companyId: session.companyId,
    actorUserId: session.sub,
    action: "profile.unlink_line",
    entity: "Employee",
    entityId: employeeId,
    ...meta,
  });
  return { ok: true as const };
}

/**
 * Links the LINE account that just answered the LINE Login round trip to the signed-in employee.
 * The proof is a signed cookie bound to this user; consent is ticked on the confirm page before this runs.
 */
export async function linkMyLine(session: SessionUser, token: string | undefined, meta?: Meta) {
  const employeeId = requireEmployeeId(session);
  const proof = token ? await verifyLineLinkToken(token) : null;
  if (!proof || proof.sub !== session.sub) {
    throw BadRequest("หมดเวลาเชื่อมต่อ LINE แล้ว กด เชื่อมต่อ LINE อีกครั้ง");
  }
  const now = new Date();
  try {
    await prisma.employee.update({
      where: { id: employeeId },
      data: {
        lineUserId: proof.lineUserId,
        lineLinkCode: null,
        lineLinkCodeExpiresAt: null,
        lineConsentAt: now,
        lineLinkedAt: now,
      },
    });
  } catch (err) {
    // lineUserId is unique: this LINE account already belongs to another employee.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw BadRequest("บัญชี LINE นี้เชื่อมกับพนักงานคนอื่นอยู่ ให้เจ้าของเดิมกด ยกเลิกการเชื่อมต่อ ก่อน หรือแจ้ง HR");
    }
    throw err;
  }
  await writeAudit({
    companyId: session.companyId,
    actorUserId: session.sub,
    action: "profile.link_line",
    entity: "Employee",
    entityId: employeeId,
    ...meta,
  });
  return { ok: true as const };
}
