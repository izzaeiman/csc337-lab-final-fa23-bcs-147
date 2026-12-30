import "server-only";
import { CORRELATION_HEADER } from "./correlation";
import { requestLogger } from "./logger";
import type { ErrorBody } from "./types";

/** The API answered with an error status. `body` is what it said. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ErrorBody,
  ) {
    super(body.error.message);
    this.name = "ApiError";
  }
}

/** The API did not answer at all. */
export class ApiUnreachableError extends Error {
  constructor(cause: unknown) {
    super("The booking API is not reachable.", { cause });
    this.name = "ApiUnreachableError";
  }
}

/** Server-only on purpose: no NEXT_PUBLIC_ prefix, so the address never reaches the browser. */
export function apiBaseUrl(): string {
  const url = process.env.API_BASE_URL;
  if (!url) throw new Error("API_BASE_URL is not set. See .env.example.");
  return url.replace(/\/+$/, "");
}

interface ApiOptions {
  correlationId: string;
  method?: "GET" | "POST" | "PATCH";
  body?: unknown;
  accessToken?: string;
  /** Seconds the response may be reused (ISR). Leave out for a fresh read on every request. */
  revalidate?: number;
  timeoutMs?: number;
}

/** The only place that calls the API. It passes the correlation id on and logs each call. */
export async function callApi<T>(path: string, options: ApiOptions): Promise<T> {
  const { correlationId, method = "GET", body, accessToken, revalidate, timeoutMs = 10_000 } = options;
  const log = requestLogger(correlationId);
  const startedAt = performance.now();
  const took = () => Math.round(performance.now() - startedAt);

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        [CORRELATION_HEADER]: correlationId,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      ...(revalidate === undefined ? { cache: "no-store" } : { next: { revalidate } }),
    });
  } catch (error) {
    log.error({ upstream: path, method, durationMs: took(), err: error }, "api call failed");
    throw new ApiUnreachableError(error);
  }

  const payload: unknown = await response.json().catch(() => null);
  log[response.ok ? "info" : "warn"](
    { upstream: path, method, status: response.status, durationMs: took() },
    "api call finished",
  );

  if (!response.ok) {
    const known = (payload as ErrorBody | null)?.error?.message;
    throw new ApiError(
      response.status,
      known
        ? (payload as ErrorBody)
        : { error: { code: "API_ERROR", message: `The booking API answered with status ${response.status}.` } },
    );
  }
  return payload as T;
}
