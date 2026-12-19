import { type NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { signLineLinkToken } from "@/lib/auth/jwt";
import { LINE_LINK_COOKIE, OAUTH_STATE_COOKIE } from "@/lib/auth/constants";
import { sameSecret } from "@/lib/auth/navigation-api";
import { exchangeLineCode } from "@/lib/integrations/line-login";

export const runtime = "nodejs";

/** LINE sends the browser back here. Nothing is saved yet: the result waits in a signed cookie for the confirm page. */
export async function GET(req: NextRequest) {
  const back = (flag: string) => {
    const res = NextResponse.redirect(new URL(`/profile?line=${flag}`, req.url));
    res.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    return res;
  };
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const expected = req.cookies.get(OAUTH_STATE_COOKIE)?.value;
  if (req.nextUrl.searchParams.get("error")) return back("cancelled");
  if (!code || !state || !expected || !sameSecret(state, expected)) return back("invalid_state");

  try {
    const redirectUri = new URL("/api/profile/line/callback", req.url).toString();
    const profile = await exchangeLineCode(code, redirectUri);
    const token = await signLineLinkToken(session.sub, { lineUserId: profile.userId, displayName: profile.displayName });
    const res = NextResponse.redirect(new URL("/profile/line-confirm", req.url));
    res.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/", maxAge: 0 });
    res.cookies.set(LINE_LINK_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });
    return res;
  } catch (err) {
    console.error("[line-login] link failed:", err instanceof Error ? err.message : "unknown");
    return back("failed");
  }
}
