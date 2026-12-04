import type { Instrumentation } from "next";

/**
 * Next.js calls this for every error it catches on the server that no code caught first: a page that
 * failed to render, a server action, and a route that threw (the scheduled jobs under /api/cron, which
 * do not go through the shared API error handler). The API routes catch their own errors and report
 * them in lib/api/response.ts, so they do not arrive here twice.
 *
 * This file is also built for the edge runtime (middleware), which has no Node "crypto" or database.
 * The reporter is therefore loaded only inside the `NEXT_RUNTIME === "nodejs"` branch: Next.js replaces
 * that value at build time, so the edge build drops the import (an early return does not; the build
 * failed that way once).
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { reportRequestError } = await import("./lib/system-alert/request-error");
    await reportRequestError(error, request, context);
  }
};
