import "server-only";
import type { Logger } from "pino";
import { ApiError, ApiUnreachableError } from "./api-client";
import { CORRELATION_HEADER, resolveCorrelationId } from "./correlation";
import { getCurrentUser, type CurrentUser } from "./current-user";
import { requestLogger } from "./logger";
import type { ErrorBody, Role } from "./types";

interface Context<P> {
  params: P;
  correlationId: string;
  log: Logger;
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  details?: Record<string, string>,
): Response {
  const body: ErrorBody = { error: { code, message, ...(details ? { details } : {}) } };
  return Response.json(body, { status });
}

/**
 * Wrap a Route Handler so that each one logs the same way, returns the correlation id, and
 * turns API failures into JSON. An error from the API (for example 409) keeps its own status
 * and message, because the form shows that message to the student.
 */
export function route<P = Record<string, never>>(
  handler: (request: Request, context: Context<P>) => Promise<Response>,
) {
  return async (request: Request, segment: { params: Promise<P> }): Promise<Response> => {
    const startedAt = performance.now();
    const correlationId = resolveCorrelationId(request.headers.get(CORRELATION_HEADER));
    const log = requestLogger(correlationId);
    const { pathname } = new URL(request.url);

    let response: Response;
    try {
      response = await handler(request, { params: await segment.params, correlationId, log });
    } catch (error) {
      if (error instanceof ApiError) {
        response = Response.json(error.body, { status: error.status });
      } else if (error instanceof ApiUnreachableError) {
        response = errorResponse(502, "API_UNREACHABLE", "The booking service is not responding. Try again in a minute.");
      } else {
        log.error({ err: error }, "unhandled error");
        response = errorResponse(500, "INTERNAL", "Something went wrong on our side. Try again.");
      }
    }

    response.headers.set(CORRELATION_HEADER, correlationId);
    log.info(
      {
        method: request.method,
        path: pathname,
        status: response.status,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "request completed",
    );
    return response;
  };
}

/**
 * Check the session and the role inside the handler itself. The middleware does not guard
 * /api routes, and even where it does run, one check at the edge is not enough on its own.
 */
export async function requireRole(role: Role): Promise<CurrentUser | Response> {
  const user = await getCurrentUser();
  if (!user) return errorResponse(401, "UNAUTHENTICATED", "Log in to continue.");
  if (user.role !== role) return errorResponse(403, "FORBIDDEN", `Only ${role} accounts can do this.`);
  return user;
}
