import type { Instrumentation } from "next";

/**
 * Next.js calls this for every error it catches on the server that no code caught first: a page that
 * failed to render, a server action, and a route that threw (the scheduled jobs under /api/cron, which
 * do not go through the shared API error handler). The API routes catch their own errors and report
 * them in lib/api/response.ts, so they do not arrive here twice.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return; // the reporter needs the database; middleware runs on the edge
  const e = error instanceof Error ? error : new Error(String(error));
  const digest = (error as { digest?: unknown })?.digest;
  // Next.js "not found" and redirects travel as errors too; they are not faults.
  if (typeof digest === "string" && /^(NEXT_NOT_FOUND|NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK)/.test(digest)) return;
  // Awaited here rather than scheduled after the response: Next.js already runs this hook off the response path.
  const { deliverAlert } = await import("@/lib/system-alert");
  const job = context.routePath.startsWith("/api/cron/") ? `งานตั้งเวลา ${context.routePath.slice("/api/cron/".length)}` : null;
  await deliverAlert({
    source: job ?? (context.routeType === "render" ? request.path : context.routePath),
    message: `${e.name}: ${e.message}`,
    digest: typeof digest === "string" ? digest : null,
  });
};
