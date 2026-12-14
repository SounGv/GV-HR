import { CheckCircle2, CircleDashed, Clock, XCircle, type LucideIcon } from "lucide-react";

import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AccountState, AccountSummary } from "./invite-types";

const LOOK: Record<AccountState, { icon: LucideIcon; tone: string }> = {
  NONE: { icon: CircleDashed, tone: "border-border bg-surface-muted text-muted-foreground" },
  PENDING: { icon: Clock, tone: "border-warning/25 bg-warning/10 text-warning" },
  EXPIRED: { icon: XCircle, tone: "border-destructive/25 bg-destructive-muted text-destructive" },
  ACTIVE: { icon: CheckCircle2, tone: "border-success/25 bg-success-muted text-success" },
};

/** The words next to the icon. PENDING carries the expiry date so HR sees how long the link has left. */
export function accountStateLabel(account: AccountSummary): string {
  switch (account.state) {
    case "NONE":
      return "ยังไม่มีบัญชี";
    case "PENDING":
      return account.expiresAt ? `ยังไม่ตั้งรหัสผ่าน หมดอายุ ${formatDate(account.expiresAt)}` : "ยังไม่ตั้งรหัสผ่าน";
    case "EXPIRED":
      return "ลิงก์หมดอายุแล้ว";
    case "ACTIVE":
      return "ตั้งรหัสผ่านแล้ว";
  }
}

/** Whether HR can make a link for this person (every state except ACTIVE, where "ลืมรหัสผ่าน" is the path). */
export function canMakeLink(account: AccountSummary | undefined): boolean {
  return !!account && account.state !== "ACTIVE";
}

/** Account state as icon plus word, never colour alone. The word wraps; it is 14px so it reads on a phone. */
export function AccountStateBadge({ account, className }: { account: AccountSummary | undefined; className?: string }) {
  if (!account) return <span className="text-sm text-muted-foreground">-</span>;
  const { icon: Icon, tone } = LOOK[account.state];
  return (
    <span
      className={cn(
        "inline-flex items-start gap-1.5 rounded-sm border px-2 py-0.5 text-sm leading-relaxed font-medium",
        tone,
        className,
      )}
    >
      <Icon className="mt-[0.3em] size-3.5 shrink-0" aria-hidden="true" />
      <span>{accountStateLabel(account)}</span>
    </span>
  );
}
