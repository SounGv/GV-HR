import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { verifyLineLinkToken } from "@/lib/auth/jwt";
import { LINE_LINK_COOKIE } from "@/lib/auth/constants";
import { accountName } from "@/lib/format";
import { LineConfirmCard } from "@/features/profile/line-confirm-card";

export const metadata: Metadata = { title: "ยืนยันการเชื่อมต่อ LINE" };

export default async function LineConfirmPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.employee) redirect("/profile");

  const jar = await cookies();
  const token = jar.get(LINE_LINK_COOKIE)?.value;
  const proof = token ? await verifyLineLinkToken(token) : null;
  if (!proof || proof.sub !== user.id) redirect("/profile?line=expired");

  return (
    <div className="p-4 md:p-0">
      <LineConfirmCard
        employeeName={accountName(user)}
        employeeCode={user.employee.employeeCode}
        lineName={proof.displayName}
      />
    </div>
  );
}
