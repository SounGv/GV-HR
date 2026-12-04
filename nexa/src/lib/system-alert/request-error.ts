import { deliverAlert } from "./index";

/**
 * The Node side of instrumentation.ts: turns an error Next.js caught into one alert.
 * Awaited rather than scheduled after the response: Next.js already runs this hook off the response path.
 */
export async function reportRequestError(
  error: unknown,
  request: Readonly<{ path: string }>,
  context: Readonly<{ routePath: string; routeType: string }>,
): Promise<void> {
  const e = error instanceof Error ? error : new Error(String(error));
  const digest = (error as { digest?: unknown })?.digest;
  // Next.js "not found" and redirects travel as errors too; they are not faults.
  if (typeof digest === "string" && /^(NEXT_NOT_FOUND|NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK)/.test(digest)) return;
  const job = context.routePath.startsWith("/api/cron/") ? `งานตั้งเวลา ${context.routePath.slice("/api/cron/".length)}` : null;
  await deliverAlert({
    source: job ?? (context.routeType === "render" ? request.path : context.routePath),
    message: `${e.name}: ${e.message}`,
    digest: typeof digest === "string" ? digest : null,
  });
}
