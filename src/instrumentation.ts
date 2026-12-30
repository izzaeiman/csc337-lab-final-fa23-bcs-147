import type { Instrumentation } from "next";

/** Errors thrown while rendering a page also reach the structured log, with the same id. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { requestLogger } = await import("@/lib/logger");
  const { CORRELATION_HEADER, resolveCorrelationId } = await import("@/lib/correlation");
  const header = request.headers[CORRELATION_HEADER];
  requestLogger(resolveCorrelationId(Array.isArray(header) ? header[0] : header)).error(
    { err: error, method: request.method, path: request.path, route: context.routePath },
    "render failed",
  );
};
