/**
 * LINE Login (OAuth 2.0 authorization code) used only to LINK a LINE account to the employee who is already signed in.
 * It is not a way to sign in. Gated on LINE_LOGIN_CHANNEL_ID / LINE_LOGIN_CHANNEL_SECRET: without them the profile page keeps
 * the older link-code flow.
 *
 * The LINE Login channel must sit under the same LINE provider as the messaging bot, otherwise the userId it returns is
 * a different id from the one pushes are sent to.
 */

export function isLineLoginEnabled(): boolean {
  return !!process.env.LINE_LOGIN_CHANNEL_ID && !!process.env.LINE_LOGIN_CHANNEL_SECRET;
}

export function buildLineAuthUrl(state: string, redirectUri: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: process.env.LINE_LOGIN_CHANNEL_ID ?? "",
    redirect_uri: redirectUri,
    state,
    scope: "profile",
    // Offers to add the company bot as a friend in the same step; only friends can be pushed to.
    bot_prompt: "aggressive",
  });
  return `https://access.line.me/oauth2/v2.1/authorize?${params.toString()}`;
}

export interface LineLoginProfile {
  userId: string;
  displayName: string;
}

/** Trades the code for the person's LINE userId and display name. Throws on any failure; never logs the code or tokens. */
export async function exchangeLineCode(code: string, redirectUri: string): Promise<LineLoginProfile> {
  const tokenRes = await fetch("https://api.line.me/oauth2/v2.1/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: process.env.LINE_LOGIN_CHANNEL_ID ?? "",
      client_secret: process.env.LINE_LOGIN_CHANNEL_SECRET ?? "",
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!tokenRes.ok) throw new Error(`LINE token exchange failed: ${tokenRes.status}`);
  const { access_token } = (await tokenRes.json()) as { access_token?: string };
  if (!access_token) throw new Error("LINE token exchange returned no access token");

  const profileRes = await fetch("https://api.line.me/v2/profile", {
    headers: { Authorization: `Bearer ${access_token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!profileRes.ok) throw new Error(`LINE profile fetch failed: ${profileRes.status}`);
  const profile = (await profileRes.json()) as { userId?: string; displayName?: string };
  if (!profile.userId) throw new Error("LINE profile has no userId");
  return { userId: profile.userId, displayName: profile.displayName ?? "" };
}
