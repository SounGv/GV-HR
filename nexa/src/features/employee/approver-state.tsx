import { Info, TriangleAlert } from "lucide-react";

import { StatusChip } from "@/components/shared/status-chip";
import { cn } from "@/lib/utils";
import type { ApproverState } from "./types";

/**
 * Notes for a supervisor whose team's requests go to HR (approverState from /api/org/options, HR only).
 * A problem (warning): no working login, or a role without the approve / manage permission for leave, OT or
 * time corrections; the หัวหน้างาน page and the employee form say so and say who fixes it.
 * A choice (info): the supervisor handed approvals to HR (ให้ฝ่ายบุคคลอนุมัติแทน on their employee record).
 */
type Problem = Exclude<ApproverState, "ok" | "delegated">;

export const APPROVER_PROBLEM_LABEL: Record<Problem, string> = {
  no_login: "ยังไม่มีบัญชีเข้าใช้งาน",
  no_role: "ยังไม่มีบทบาทหัวหน้า",
};

const FIX: Record<Problem, string> = {
  no_login: "จนกว่า HR จะสร้างบัญชีให้ที่หน้าข้อมูลพนักงาน",
  no_role: "จนกว่าผู้ดูแลระบบจะเพิ่มบทบาท หัวหน้า ให้ที่ ตั้งค่าระบบ › ผู้ดูแลระบบ › ผู้ใช้และบทบาท",
};

export const APPROVER_DELEGATED_LABEL = "ให้ HR อนุมัติแทน";

export function approverProblem(state: ApproverState | undefined): Problem | null {
  return state === "no_login" || state === "no_role" ? state : null;
}

/** Chip for the supervisor list: icon + word, warning tone for a problem, info tone for delegated. */
export function ApproverChip({ state, className }: { state: ApproverState | undefined; className?: string }) {
  if (state === "delegated") {
    return (
      <StatusChip
        tone="info"
        dot={false}
        className={cn("whitespace-normal", className)}
        label={
          <>
            <Info className="size-3.5 shrink-0" aria-hidden="true" />
            {APPROVER_DELEGATED_LABEL}
          </>
        }
      />
    );
  }
  const problem = approverProblem(state);
  if (!problem) return null;
  return (
    <StatusChip
      tone="warning"
      dot={false}
      className={cn("whitespace-normal", className)}
      label={
        <>
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {APPROVER_PROBLEM_LABEL[problem]}
        </>
      }
    />
  );
}

/** Banner above the selected supervisor's team: what it means for the team and what to do. */
export function ApproverBanner({ state, name }: { state: ApproverState | undefined; name: string }) {
  if (state === "delegated") {
    return (
      <div role="status" className="flex items-start gap-2.5 rounded-md border border-info/25 bg-info/10 px-3 py-2.5 text-sm leading-relaxed text-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
        <p>
          <span className="font-semibold">
            {name} {APPROVER_DELEGATED_LABEL}
          </span>{" "}
          คำขอลา OT และขอแก้เวลาของลูกทีมจะไปที่ HR ถ้าจะให้ {name} อนุมัติเอง ปิด ให้ฝ่ายบุคคลอนุมัติแทน ที่หน้าข้อมูลพนักงาน
        </p>
      </div>
    );
  }
  const problem = approverProblem(state);
  if (!problem) return null;
  return (
    <div role="status" className="flex items-start gap-2.5 rounded-md border border-warning/25 bg-warning/10 px-3 py-2.5 text-sm leading-relaxed text-foreground">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
      <p>
        <span className="font-semibold">
          {name} {APPROVER_PROBLEM_LABEL[problem]}
        </span>{" "}
        เพิ่มลูกทีมได้เลย แต่คำขอของลูกทีมจะไปที่ HR แทน {FIX[problem]}
      </p>
    </div>
  );
}

/** One-line hint under the employee form's หัวหน้างาน field. Saving is still allowed. */
export function ApproverHint({ state, name }: { state: ApproverState | undefined; name: string }) {
  if (state === "delegated") {
    return (
      <p className="flex items-start gap-1.5 text-sm leading-relaxed text-info">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          {name} {APPROVER_DELEGATED_LABEL} คำขอของคนนี้จะไปที่ HR
        </span>
      </p>
    );
  }
  const problem = approverProblem(state);
  if (!problem) return null;
  return (
    <p className="flex items-start gap-1.5 text-sm leading-relaxed text-warning">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        {name} {APPROVER_PROBLEM_LABEL[problem]} บันทึกได้ แต่คำขอของคนนี้จะไปที่ HR แทน {FIX[problem]}
      </span>
    </p>
  );
}
