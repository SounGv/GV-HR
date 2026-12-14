import type { Metadata } from "next";

import { StartForm } from "@/features/auth/start-form";

// The link is private: no search indexing, and the token must not travel in a Referer header to anywhere else.
export const metadata: Metadata = {
  title: "ตั้งรหัสผ่านครั้งแรก",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * What a new employee opens from the link HR sends (/start/<token>). Same look as the sign-in page: a blue band with the wordmark,
 * and a light form beside it (below it on a phone). The token is only read here and handed to the form; it is never logged or stored.
 */
export default async function StartPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="login-page min-h-dvh bg-white lg:grid lg:grid-cols-2">
      <section className="flex min-h-[150px] flex-col items-center justify-center gap-2 bg-primary px-6 pt-[calc(env(safe-area-inset-top)+2rem)] pb-8 text-center text-primary-foreground lg:min-h-dvh">
        <p className="text-[44px] leading-[1.15] font-bold tracking-tight lg:text-[64px]">
          GV One
          <span className="mt-1 block text-sm font-medium tracking-[0.32em] opacity-90">GADGET VILLA</span>
        </p>
        <p className="text-base opacity-90">ระบบบริหารงานบุคคลและเงินเดือน</p>
      </section>

      <section className="gv-login-light flex items-start justify-center px-5 pt-8 pb-[calc(env(safe-area-inset-bottom)+2rem)] lg:items-center lg:px-12 lg:py-10">
        <div className="w-full max-w-[380px]">
          <StartForm token={token} />
        </div>
      </section>
    </div>
  );
}
