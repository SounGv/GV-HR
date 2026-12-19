import { randomBytes } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { OAUTH_STATE_COOKIE } from "@/lib/auth/constants";
import { buildLineAuthUrl, isLineLoginEnabled } from "@/lib/integrations/line-login";

export const runtime = "nodejs";

/** Starts "connect my LINE": needs a signed-in session, then sends the browser to LINE. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  if (!isLineLoginEnabled()) return NextResponse.redirect(new URL("/profile?line=disabled", req.url));

  const state = randomBytes(24).toString("hex");
  const redirectUri = new URL("/api/profile/line/callback", req.url).toString();
  const res = NextResponse.redirect(buildLineAuthUrl(state, redirectUri));
  res.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 300,
  });
  return res;
}
