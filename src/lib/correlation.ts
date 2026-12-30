export const CORRELATION_HEADER = "x-correlation-id";

const SAFE_ID = /^[\w.:-]{1,100}$/;

/**
 * Use the caller's correlation id, or create one. A caller controls this header, so anything
 * that is not a short plain token is replaced instead of being copied into the logs.
 */
export function resolveCorrelationId(incoming: string | null | undefined): string {
  return incoming && SAFE_ID.test(incoming) ? incoming : crypto.randomUUID();
}
