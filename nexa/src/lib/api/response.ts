import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { AppError, type ErrorCode } from "./errors";
import { slimAvatars } from "@/lib/avatar";
import { reportSystemError } from "@/lib/system-alert";
import { sourceFromStack } from "@/lib/system-alert/policy";

/**
 * Standard success/error envelope so every endpoint responds consistently:
 *   success → { data, meta? }
 *   error   → { error: { code, message, details? } }
 */

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// Every success response passes employee photos through slimAvatars: a stored
// photo is ~200 KB, so lists carry its short address and the browser loads it separately.
export function ok<T>(data: T, init?: number | ResponseInit) {
  const responseInit = typeof init === "number" ? { status: init } : init;
  return NextResponse.json({ data: slimAvatars(data) }, responseInit);
}

export function okPaginated<T>(data: T[], meta: PageMeta) {
  return NextResponse.json({ data: slimAvatars(data), meta });
}

export function created<T>(data: T) {
  return NextResponse.json({ data: slimAvatars(data) }, { status: 201 });
}

export function noContent() {
  return new NextResponse(null, { status: 204 });
}

function errorBody(code: ErrorCode, message: string, details?: unknown) {
  return { error: { code, message, ...(details ? { details } : {}) } };
}

const GENERIC_VALIDATION_MESSAGE = "ข้อมูลบางช่องไม่ถูก ตรวจช่องที่มีตัวแดงแล้วส่งอีกครั้ง";
const THAI_TEXT = /[฀-๿]/;

/**
 * Forms do not mark fields from `details`, so the toast must name the problem.
 * Our schemas carry Thai messages; Zod's own defaults are English, so only a
 * Thai first-issue message is shown and anything else falls back to the generic text.
 */
function validationMessage(err: ZodError): string {
  const first = err.issues[0]?.message?.trim();
  return first && THAI_TEXT.test(first) ? first : GENERIC_VALIDATION_MESSAGE;
}

/**
 * Central error mapper. Wrap route-handler bodies in try/catch and pass the
 * caught value here — it normalizes AppError, ZodError, and Prisma known errors
 * into the standard envelope, and never leaks internals for unexpected errors.
 */
export function handleApiError(err: unknown): NextResponse {
  if (err instanceof AppError) {
    return NextResponse.json(errorBody(err.code, err.message, err.details), {
      status: err.status,
    });
  }

  if (err instanceof ZodError) {
    return NextResponse.json(errorBody("VALIDATION", validationMessage(err), err.flatten()), {
      status: 422,
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    // P2002 = unique constraint, P2025 = record not found
    if (err.code === "P2002") {
      return NextResponse.json(
        errorBody("CONFLICT", "ข้อมูลนี้มีอยู่ในระบบแล้ว", { target: err.meta?.target }),
        { status: 409 },
      );
    }
    if (err.code === "P2025") {
      return NextResponse.json(errorBody("NOT_FOUND", "หารายการนี้ไม่เจอ เปิดหน้านี้ใหม่"), { status: 404 });
    }
  }

  // Unknown / unexpected — log server-side, return opaque 500.
  console.error("[api] unhandled error:", err);
  // Expected errors above are answers to the person; this one is a fault, so the admins hear about it.
  const e = err instanceof Error ? err : new Error(String(err));
  reportSystemError({ source: sourceFromStack(e.stack), message: `${e.name}: ${e.message}` });
  return NextResponse.json(errorBody("INTERNAL", "ระบบขัดข้อง ลองใหม่ ถ้ายังไม่ได้ แจ้ง HR"), {
    status: 500,
  });
}
